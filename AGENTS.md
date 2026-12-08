# AGENTS.md — CompriX（scu-broker）

算力 / Token 行情大厅 + Broker 成交操作系统。核心原则：**人谈机记**——线下谈价，系统记状态、报价、财务与脱敏动态。

## 仓库结构（npm workspaces 风格 monorepo，无根级依赖）

```
apps/api           Express + Sequelize + MySQL/MariaDB（ESM，"type": "module"）
apps/web-customer  Vue3 + Tailwind    客户行情大厅      dev :5173
apps/web-admin     Vue3 + Element Plus Broker/Admin     dev :5174（base /admin/）
apps/web-partner   Vue3 + Element Plus 供给伙伴门户     dev :5175（base /partner/）
apps/website       Vue3 + TypeScript + Tailwind 营销官网 dev :5176
deploy/            生产 Nginx / systemd / MariaDB 配置与部署脚本
nginx/             docker-compose 本地一体化 Nginx 配置
uploads/           凭证等上传文件（勿提交内容）
docs/              产品设计与需求（唯一需求源）、测试说明、团队规范
plane/             Plane 任务台账
```

## 常用命令

```bash
# 基础设施
docker compose up -d mysql                      # 本地 MySQL 8.0（库 comprix）

# API（:3000）
cp apps/api/.env.example apps/api/.env
cd apps/api && npm install
npm run db:seed                                  # 建表 + 种子数据（与生产种子一致）
FRD_SCHEDULER=0 npm run dev                      # 开发建议关掉 FRD 定时器

# 前端（各自目录 npm install && npm run dev，或根目录）
npm run dev:customer / dev:admin / dev:partner / dev:website

# 测试（需先起 MySQL、seed、并保持 API 运行）
cd apps/api && npm run test:functional           # 或根目录 npm test

# 构建
npm run build                                    # 全部前端
npm run build:comprix                            # 根路径部署变体
```

## 后端约定（apps/api）

- **ESM**：所有 `import` 必须带 `.js` 扩展名。
- **目录**：`src/routes/`（按角色分：auth / customer / admin / frd / listings-public）、`src/services/`（业务核心：ledger 账本、index-engine 指数、forward-settle 远期结算、delivery 交割、spot-book 现货簿、margin-monitor 风控等）、`src/models/`（Sequelize 模型：index.js / frd-models.js / listing-models.js）、`src/jobs/`（定时任务）。
- **路由挂载**（`src/index.js`）：`/api`（auth）、`/api/customer`、`/api/admin`、`/api/frd`、`/api/public`；健康检查 `/api/health`；统一响应 `{ code, message, data }`。
- **Schema 演进**：启动时用 `ensureColumn` / `ensureModifyColumn` 幂等补列/改列，再 `sequelize.sync()`（默认非 alter）。**不要**开 `alter: true`（会在 MySQL 上叠加索引导致 64 上限启动失败）；需要改表走 `npm run db:sync` 或 `DB_SYNC_ALTER=1`。
- **鉴权**：JWT（`src/middleware/auth.js`），角色 `customer / broker / admin / partner`；客户登录支持邮箱或手机号 + 密码。
- **资金两条线**：Ledger 管 FRD 衍生品可用/冻结；Payment 管 RFQ 订单应收应付。结算价以价格公告**双人复核**为准——改资金/价格相关逻辑前先读 `docs/产品设计与需求.md`。
- **文件上传**：Multer 内存接收后由服务端上传到阿里云 OSS（`admin-prod-files` / `oss-cn-shanghai`）；开发环境写入 `dev/`，正式环境写入 `prod/`，可用 `OSS_UPLOAD_PREFIX` 显式指定。生产 ECS 使用 `ecs_ram_role` 实例 RAM 角色并自动刷新临时凭证；本地开发使用未跟踪 `.env` 中独立的低权限 RAM 用户凭证。长期凭证不能进入生产服务器配置、代码或前端。`/uploads` 代理读取新 OSS 文件并继续服务历史本地文件。

## 前端约定

- 每端 `src/api.js` 封装请求；`src/views/` 页面；`src/router.js` 路由。
- 生产构建靠环境变量定路径：`VITE_BASE`（页面 base）+ `VITE_API_BASE`（API 前缀）。生产部署前缀为 `/scu`，见 README「生产部署」一节。
- web-admin / web-partner 本地 dev 时路径已带 base（`/admin/`、`/partner/`）。
- 后台管理页标题行只放页面标题和主要操作按钮，主要操作按钮靠右；不在标题下添加解释性副标题。

## 环境与密钥

- 后端配置全走 `apps/api/.env`（模板 `.env.example`）：DB_*、JWT_SECRET、SMTP_*、SMS_ENABLED、DEV_OTP、ADMIN_PHONE/PASSWORD、PUBLIC_PATH_PREFIX（子路径部署设 `/scu`）、OSS_BUCKET、OSS_REGION、OSS_UPLOAD_PREFIX、OSS_CREDENTIAL_MODE、OSS_ECS_ROLE_NAME、OSS_ACCESS_KEY_ID/SECRET（仅本地开发）。
- **绝不提交真实密钥**；`.da/standards.json` 配了 secret 扫描模式，`da standards scan` 会硬拦 `.env`。
- 未配 SMTP 时开发环境邮件验证码固定为 `DEV_OTP`（默认 `123456`）。

## 测试

- 功能测试在 `apps/api/tests/`，`run.js` 入口，`cases/01`…`16` 按域编号（鉴权/RFQ/报价/订单/财务/指数/远期/交割/FRD/页面接口）。
- 跑测前置：`docker compose up -d mysql` → `npm run db:seed` → `FRD_SCHEDULER=0 npm run dev`（保持运行）→ `npm run test:functional`。
- 页面接口覆盖矩阵与缺口见 `docs/测试说明.md`；新增页面接口应同步补 `cases/16-page-apis.js` 用例并更新矩阵。

## 需求开发规范（OpenSpec）

- 新增或变更产品需求时，统一在 `docs/feature/` 按 OpenSpec 的 spec-driven 结构维护；不要把新需求只写在代码、任务描述或零散文档中。
- `docs/feature/specs/` 保存当前已生效的系统行为，按业务能力分目录，每个能力使用 `spec.md`；它是需求基线，描述系统**现在应该如何工作**。
- `docs/feature/changes/<change-name>/` 保存一个尚未完成的需求变更。`change-name` 使用简洁、稳定、可读的 kebab-case 名称；每个变更至少包含：
  - `proposal.md`：说明背景/动机、变更范围、目标及非目标、影响的业务能力。
  - `specs/<capability>/spec.md`：只写该变更对对应能力的规范增量，使用 `## ADDED|MODIFIED|REMOVED Requirements` 及 `### Requirement:`、`#### Scenario:` 描述可验证行为；不受影响的需求不要重复复制。
  - `tasks.md`：按可独立验证的实现步骤列出任务，完成后勾选；涉及设计决策或重要权衡时增加 `design.md`。
- 开发流程：先阅读相关现行 `specs/` 和 `docs/产品设计与需求.md`，创建并评审变更提案及规范增量，再实施代码与测试；不要在需求意图未明确时自行改变资金、价格、权限或结算规则。
- 实现完成后核对规范增量、测试和文档；将已落地的增量合并更新到 `docs/feature/specs/` 对应能力的现行 `spec.md`，确认 `tasks.md` 全部完成，再把整个变更目录移入 `docs/feature/changes/archive/` 留作审计记录。未完成或未验收的变更不得归档。
- 业务/API/架构变更仍须遵守本文档的文档同步要求；OpenSpec 需求文件不能替代 `docs/产品设计与需求.md`、根 README 或测试覆盖矩阵的必要更新。

## Git 规范（docs/TEAM_STANDARDS.md）

- Commit：`<type>(<scope>): <subject>`，body 必须带 `Task: <任务 ID>`（未完成加 `[WIP]`）；type 取 feat/fix/docs/style/refactor/perf/test/chore/revert。
- 分支：`feat/xxx`、`fix/xxx`、`hotfix/xxx`、`release/xxx`、`docs/xxx` 等。
- 原子提交：一个 commit 一个可独立说明的功能点。
- **文档同步**：功能 / API / 架构变更必须同步 `docs/产品设计与需求.md` 和根 README。

## 注意事项

- API 响应禁用缓存（`/api` 已加 no-store 头），不要在网关/CDN 层给 `/api` 加缓存。
- 生产端口：API **3010**，`PUBLIC_PATH_PREFIX=/scu`；静态文件在 `/opt/scu-broker/www/scu/`。详见 `deploy/README.md`。
- 需求有疑问时以 `docs/产品设计与需求.md` 为准，它是唯一设计目标与需求源。
