import { Router } from 'express';
import path from 'node:path';
import { authRequired, requireRoles } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AppError, ok } from '../utils/errors.js';
import { deleteObject, getObjectStream, isOssObjectKey, uploadObject } from '../services/oss-storage.js';

const router = Router();
const contractMimeTypesByExtension = {
  '.doc': new Set(['application/msword', 'application/octet-stream']),
  '.docx': new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/octet-stream',
  ]),
  '.pdf': new Set(['application/pdf', 'application/octet-stream']),
  '.jpg': new Set(['image/jpeg', 'application/octet-stream']),
  '.jpeg': new Set(['image/jpeg', 'application/octet-stream']),
  '.png': new Set(['image/png', 'application/octet-stream']),
  '.gif': new Set(['image/gif', 'application/octet-stream']),
  '.webp': new Set(['image/webp', 'application/octet-stream']),
};

function validateContractFile(file) {
  const fileName = path.posix.basename(String(file.originalname || '').replaceAll('\\', '/'));
  const extension = path.extname(fileName).toLowerCase();
  if (!file.size) throw new AppError('上传文件不能为空');
  if (!contractMimeTypesByExtension[extension]?.has(String(file.mimetype || '').toLowerCase())) {
    throw new AppError('仅支持 Word、PDF、JPG、PNG、GIF 或 WebP 文件');
  }
  if (!fileName || fileName.length > 255) throw new AppError('文件名不能超过 255 个字符');
  return fileName;
}

router.post('/', authRequired, requireRoles('broker', 'admin'), upload.single('file'), async (req, res, next) => {
  let objectKey;
  try {
    if (!req.file) throw new AppError('请选择上传文件');
    const fileName = validateContractFile(req.file);
    objectKey = await uploadObject(req.file, 'auction');
    ok(res, {
      object_key: objectKey,
      file_name: fileName,
      content_type: req.file.mimetype,
      size: req.file.size,
    });
  } catch (error) {
    if (objectKey) await deleteObject(objectKey).catch(() => {});
    next(error);
  }
});

router.get('/*', async (req, res, next) => {
  const objectKey = String(req.params[0] || '');
  if (
    !objectKey
    || objectKey.includes('\\')
    || path.posix.normalize(objectKey) !== objectKey
    || objectKey.split('/').includes('..')
  ) {
    return next(new AppError('文件不存在', 404, 'FILE_NOT_FOUND'));
  }
  if (!isOssObjectKey(objectKey)) {
    return next(new AppError('文件不存在', 404, 'FILE_NOT_FOUND'));
  }
  // 拍卖附件必须经带交易归属和可见性校验的专用下载接口读取。
  if (/^(dev|prod)\/auction\//i.test(objectKey)) {
    return next(new AppError('文件不存在', 404, 'FILE_NOT_FOUND'));
  }

  try {
    const result = await getObjectStream(objectKey);
    const stream = result.stream;
    const headers = result.res?.headers || {};
    const filename = path.posix.basename(objectKey);
    res.setHeader('Content-Type', headers['content-type'] || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      headers['content-disposition'] || `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (headers['content-length']) res.setHeader('Content-Length', headers['content-length']);
    res.setHeader('Cache-Control', 'private, no-store');
    stream.on('error', (error) => {
      if (res.headersSent) res.destroy(error);
      else next(error);
    });
    stream.pipe(res);
  } catch (error) {
    next(error);
  }
});

export default router;
