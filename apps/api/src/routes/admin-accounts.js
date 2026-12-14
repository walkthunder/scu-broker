import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Op, col, fn, where as sqlWhere } from 'sequelize';
import { sequelize } from '../config/database.js';
import { User } from '../models/index.js';
import { authRequired, requireRoles } from '../middleware/auth.js';
import { AppError, ok } from '../utils/errors.js';
import { passwordValidationMessage } from '../utils/password-policy.js';

const router = Router();
const adminOnly = [authRequired, requireRoles('admin')];
const ACCOUNT_ROLES = new Set(['customer', 'partner', 'broker', 'admin']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const PHONE_RE = /^1\d{10}$/;
const ACCOUNT_FIELDS = [
  'id',
  'name',
  'email',
  'phone',
  'role',
  'customer_company_id',
  'supplier_id',
];
const ACCOUNT_ATTRIBUTES = [...ACCOUNT_FIELDS, 'createdAt'];

function normalizeAccountFields(body = {}, current = null) {
  const name = String(body.name ?? current?.name ?? '').trim();
  const emailValue = body.email === undefined ? current?.email : body.email;
  const phoneValue = body.phone === undefined ? current?.phone : body.phone;
  const email = String(emailValue || '').trim().toLowerCase() || null;
  const phone = String(phoneValue || '').trim() || null;

  if (!name) throw new AppError('姓名必填');
  if (name.length > 100) throw new AppError('姓名不能超过 100 个字符');
  if (!email && !phone) throw new AppError('邮箱和手机号至少填写一个');
  if (email && (!EMAIL_RE.test(email) || email.length > 200)) {
    throw new AppError('邮箱格式不正确');
  }
  if (phone && (!PHONE_RE.test(phone) || phone.length > 20)) {
    throw new AppError('手机号格式不正确');
  }

  return { name, email, phone };
}

function assertPassword(password) {
  const value = String(password || '');
  const message = passwordValidationMessage(value);
  if (message) throw new AppError(message);
  return value;
}

function accountView(user) {
  const plain = user.get({ plain: true });
  return {
    ...Object.fromEntries(ACCOUNT_FIELDS.map((field) => [field, plain[field] ?? null])),
    created_at: plain.createdAt ?? plain.created_at ?? null,
  };
}

async function assertUniqueContacts({ email, phone }, excludeId = null, transaction = null) {
  const conditions = [];
  if (email) conditions.push(sqlWhere(fn('LOWER', col('email')), email));
  if (phone) conditions.push({ phone });
  if (!conditions.length) return;

  const where = { [Op.or]: conditions };
  if (excludeId != null) where.id = { [Op.ne]: excludeId };
  const existing = await User.findOne({ where, transaction });
  if (existing) throw new AppError('邮箱或手机号已被其他账号占用', 409);
}

router.get('/', ...adminOnly, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.page_size, 10) || 20));
    const where = { deleted_at: null };
    const role = String(req.query.role || '').trim();
    const keyword = String(req.query.keyword || '').trim();

    if (role) {
      if (!ACCOUNT_ROLES.has(role)) throw new AppError('账号类型无效');
      where.role = role;
    } else {
      where.role = { [Op.in]: [...ACCOUNT_ROLES] };
    }
    if (keyword) {
      const like = `%${keyword.replace(/[\\%_]/g, '\\$&')}%`;
      where[Op.or] = [
        { name: { [Op.like]: like } },
        { email: { [Op.like]: like } },
        { phone: { [Op.like]: like } },
      ];
    }

    const result = await User.findAndCountAll({
      where,
      attributes: ACCOUNT_ATTRIBUTES,
      order: [['id', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    ok(res, {
      rows: result.rows.map(accountView),
      total: result.count,
      page,
      page_size: pageSize,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/', ...adminOnly, async (req, res, next) => {
  try {
    const body = req.body || {};
    const role = String(body.role || '').trim();
    if (!ACCOUNT_ROLES.has(role)) throw new AppError('账号类型无效');
    const fields = normalizeAccountFields(body);
    const password = assertPassword(body.password);
    await assertUniqueContacts(fields);
    const user = await User.create({
      ...fields,
      role,
      password_hash: await bcrypt.hash(password, 10),
    });
    ok(res, accountView(user), '账号已创建');
  } catch (error) {
    next(error);
  }
});

router.put('/:id', ...adminOnly, async (req, res, next) => {
  try {
    const user = await User.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!user) throw new AppError('账号不存在', 404);
    const fields = normalizeAccountFields(req.body, user);
    await assertUniqueContacts(fields, user.id);
    await user.update(fields);
    ok(res, accountView(user), '账号资料已更新');
  } catch (error) {
    next(error);
  }
});

router.post('/:id/reset-password', ...adminOnly, async (req, res, next) => {
  try {
    const user = await User.findOne({
      where: { id: req.params.id, deleted_at: null },
    });
    if (!user) throw new AppError('账号不存在', 404);
    const password = assertPassword(req.body?.password);
    user.password_hash = await bcrypt.hash(password, 10);
    await user.save();
    ok(res, { id: user.id }, '密码已重置');
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', ...adminOnly, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  let committed = false;
  try {
    const candidate = await User.findByPk(req.params.id, { transaction });
    if (!candidate || candidate.deleted_at) throw new AppError('账号不存在', 404);
    if (Number(candidate.id) === Number(req.user.id)) {
      throw new AppError('不能删除当前登录账号');
    }

    if (candidate.role === 'admin') {
      const activeAdmins = await User.findAll({
        where: { role: 'admin', deleted_at: null },
        attributes: ['id'],
        order: [['id', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (activeAdmins.length <= 1) {
        throw new AppError('不能删除最后一个有效 Admin 账号');
      }
    }

    const user = await User.findOne({
      where: { id: req.params.id, deleted_at: null },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user) throw new AppError('账号不存在', 404);
    const deletedAt = new Date();
    await user.update({ deleted_at: deletedAt }, { transaction });
    await transaction.commit();
    committed = true;
    ok(res, { id: user.id, deleted_at: deletedAt }, '账号已逻辑删除');
  } catch (error) {
    if (!committed && !transaction.finished) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error('[admin/accounts] transaction rollback failed:', rollbackError.message);
      }
    }
    next(error);
  }
});

export default router;
