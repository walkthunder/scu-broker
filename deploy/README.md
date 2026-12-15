# CompriX 生产部署

## 环境二：comprix.guiyuanengine.com（子域名 + 路径分端，推荐）

| 入口 | URL |
|------|-----|
| 客户前台 | https://comprix.guiyuanengine.com/ |
| 管理后台 | https://comprix.guiyuanengine.com/admin/ |
| 伙伴门户 | https://comprix.guiyuanengine.com/partner/ |
| API 健康检查 | https://comprix.guiyuanengine.com/api/health |

链路：阿里云 CDN（HTTPS）直回源——静态三端（`/`、`/admin/`、`/partner/`）由 CDN 直接回源 OSS `scu-broker-web/scu/`（路径→前缀映射与 SPA 回退由 CDN 回源 URI 重写规则实现，含 `/assets/`→`/scu/customer/assets/`、无扩展名路径→对应端 `index.html`）；`/api/`、`/uploads/` 由 CDN 条件源站（规则引擎匹配 `*/api/*`、`*/uploads/*`）回源 ECS nginx（:80，回源 HOST = comprix.guiyuanengine.com，回源协议强制 HTTP）→ API `127.0.0.1:3010`。CI 的 RAM 账号仅授权 `scu/*` 前缀。

注意：bucket `scu-broker-web` 在另一个阿里云账号下，需其开启 `scu/*` 匿名读（bucket policy `oss:GetObject`，Principal `*`），否则静态资源一律 403。ECS 上的 `deploy/nginx-comprix.conf` 仍承载 `/api/`、`/uploads/` 反代；其中 OSS 相关 location 已不再被 CDN 流量触发，仅作本机兜底。

前端 API 路径：构建时注入 `VITE_API_BASE=/api`（默认值即 `/api`，**不要**沿用 `/scu` 环境的 `/scu/api`）；API 侧 `.env` 的 `PUBLIC_PATH_PREFIX` 留空。

**持续部署**：创建符合 `v主版本.次版本.修订版本` 格式的 Git tag（例如 `v0.0.12`）触发 `.github/workflows/release-deploy.yml`。workflow 比较当前 tag 与最近的祖先版本 tag，只发布期间发生变化的项目；仓库尚无祖先版本 tag 时发布全部五个项目。`apps/web-customer`、`apps/web-admin`、`apps/website`、`apps/web-partner` 分别构建并同步到 `oss://scu-broker-web/scu/customer/`、`admin/`、`website/`、`partner/`；`apps/api` 变更时同步到 ECS 并由 PM2 重启。`deploy/nginx-comprix.conf` 变更时，在同一 workflow 中同步 Nginx 配置并校验、重载。所需 GitHub Actions Secrets：`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`ECS_HOST`、`ECS_USER`、`ECS_SSH_PRIVATE_KEY`、`DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`。

```bash
git tag v0.0.12
git push origin v0.0.12
```

手动构建与发布（开发机，仓库根目录）：

```bash
npm run build:comprix
# 上传静态到 OSS（scu/ 前缀下三端独立目录，对应 /、/admin/、/partner/）
ossutil cp -rf apps/web-customer/dist/ oss://scu-broker-web/scu/customer/
ossutil cp -rf apps/web-admin/dist/    oss://scu-broker-web/scu/admin/
ossutil cp -rf apps/web-partner/dist/  oss://scu-broker-web/scu/partner/
# API 代码仍 rsync 到 ECS 后 systemctl restart scu-api
```

阿里云侧一次性配置：DNS 加 `comprix` 记录 → CDN 添加加速域名并上传 HTTPS 证书 → 回源到 ECS:80（回源 HOST 为域名本身）。详细步骤见本文件末尾「附录：阿里云 CDN 配置」。

---

## 环境一：computx（路径前缀 `/scu`，已停用）

> 2026-12-12 实测：旧域名 `computx.webinfra.cloud` 已无法连接。以下地址与部署步骤仅作历史参考，现网请使用「环境二」。

| 入口 | URL |
|------|-----|
| 客户前台 | https://computx.webinfra.cloud/scu/ |
| 管理后台 | https://computx.webinfra.cloud/scu/admin/ |
| 伙伴门户 | https://computx.webinfra.cloud/scu/partner/ |
| API 健康检查 | https://computx.webinfra.cloud/scu/api/health |

**源站 SSH（勿用域名 SSH）**：域名走 CDN，仅 443；部署请用 `root@111.231.6.34`，路径 `/opt/scu-broker`，服务 `scu-api`（`:3010`）。同机有其它 Docker 业务，禁止 `docker system prune` / 停无关容器。

与同机 Dify（域名根路径 `/`）隔离：仅增加 Nginx `location ^~ /scu*`，不改既有反代。

## 试用账号（种子数据）

与本地 `npm run db:seed` 一致：

| 角色 | 账号 | 密码获取方式 |
|------|------|--------------|
| 客户买方 | `buyer@comprix.local` | 联系运营获取 |
| 客户卖方 | `seller@comprix.local` | 联系运营获取 |
| Admin | `13800000000` | 管理员通过密码管理器配置并保管 |
| Broker | `13800000001` | 管理员通过密码管理器配置并保管 |

客户前台可用邮箱或手机号登录；后台 Admin/Broker 用手机号（或已绑邮箱）。买方/卖方种子账号已开通实物交割白名单。试用账号密码不在代码库或部署文档中保存。

首次部署运行 `setup-db-env.sh` 前，在当前终端环境中设置 `.env.example` 列出的七个种子账号密码变量（`ADMIN_PASSWORD`、`SEED_BROKER_1/2/3_PASSWORD`、`SEED_BUYER_PASSWORD`、`SEED_SELLER_PASSWORD`、`SEED_PARTNER_PASSWORD`）。每个密码至少 12 个字符，包含大写字母、小写字母、数字和特殊字符，不含空白字符，不超过 72 个 UTF-8 字节，且七个值必须互不相同。需要轮换现有数据库中的预设账号时，在 API 目录运行 `npm run db:rotate-seed-passwords`；普通 `db:seed` 不会重置已有账号密码。

## 服务器布局

| 路径 / 服务 | 说明 |
|-------------|------|
| `/opt/scu-broker/` | 代码、静态站、uploads |
| `/opt/scu-broker/www/scu/` | 客户前台静态资源 |
| `/opt/scu-broker/www/scu/admin/` | 管理后台静态资源 |
| `scu-api.service` | API，监听 `127.0.0.1:3010`（避免与同机 :3000 冲突） |
| MariaDB 库 `comprix` | 业务库；勿动同机其它库（如 `deployflow`） |
| `/opt/scu-broker/apps/api/.env` | 生产密钥（权限 600，**不进 Git**） |

### API 文件上传 OSS 配置

订单/报价/拍卖附件及交割凭证由 API 服务端上传到 OSS Bucket `admin-prod-files`（华东 2 / 上海，地域标识 `oss-cn-shanghai`）。默认 `NODE_ENV=production` 写入 `prod/`，其他环境写入 `dev/`；可用 `OSS_UPLOAD_PREFIX=dev|prod` 显式覆盖。Docker Compose 本地开发已固定使用 `dev/`。

生产 API 使用 ECS 实例 RAM 角色访问 OSS。为 ECS 创建并绑定实例 RAM 角色，授予其对 `admin-prod-files/prod/*` 上传、读取及失败清理所需的最小权限；角色名称可自动发现，也可通过 `OSS_ECS_ROLE_NAME` 指定。`deploy/setup-db-env.sh` 会将生产 API 配置为 `OSS_CREDENTIAL_MODE=ecs_ram_role`，阿里云 Credentials SDK 自动获取并刷新 STS 凭证，ECS `.env` 不再保存长期 OSS AccessKey。

本地 API 不在 ECS 上，无法从 ECS 元数据服务获取实例角色。开发环境使用 `OSS_CREDENTIAL_MODE=static`，在未跟踪的 `apps/api/.env` 中配置独立、低权限的开发 RAM 用户凭证；本地 Docker Compose 会从该文件读取凭证并写入 `dev/` 前缀。不要复用生产凭证，也不要将密钥放入 GitHub 前端构建变量或提交到仓库。

新文件从 `/uploads/...` 由 API 代理读取；部署前已经存放在 `/opt/scu-broker/uploads` 的文件仍由本地目录提供，不会自动迁移。

## 本目录脚本

| 文件 | 作用 |
|------|------|
| `nginx-scu.snippet.conf` | 插入 `computx.conf`、位于 `location /` **之前** |
| `mariadb-lowmem.cnf` | 同机低内存：`innodb_buffer_pool=128M` 等 |
| `setup-db-env.sh` | 建库用户、写 `.env`、`npm install` |
| `scu-api.service` | systemd 单元（MemoryMax=512M） |
| `activate.sh` | 插入 Nginx 片段、seed、启 API |
| API `npm run db:seed:market` | 幂等回填近 N 日参考价 + 当日公告/指数/做市（不重置账号） |
| API `npm run db:seed:spot-book` | 幂等重铺 H100·上海现货演示盘口 |
| API `npm run db:seed:buyer-holdings` | 幂等整理买方试用预售/权益（作废脏单） |

## 更新发布（简要）

在开发机：

```bash
VITE_BASE=/scu/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-customer
VITE_BASE=/scu/admin/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-admin
VITE_BASE=/scu/partner/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-partner
rsync -az --delete --exclude admin --exclude partner apps/web-customer/dist/ root@111.231.6.34:/opt/scu-broker/www/scu/
rsync -az --delete apps/web-admin/dist/ root@111.231.6.34:/opt/scu-broker/www/scu/admin/
rsync -az --delete apps/web-partner/dist/ root@111.231.6.34:/opt/scu-broker/www/scu/partner/
rsync -az --exclude node_modules --exclude .env apps/api/ root@111.231.6.34:/opt/scu-broker/apps/api/
```

在服务器：

```bash
cd /opt/scu-broker/apps/api && npm install --omit=dev
# 日切后若大厅空价：幂等补行情（不重置账号）
npm run db:seed:market
systemctl restart scu-api
# Nginx 若仅改静态可不动；改 location 后: nginx -t && kill -HUP $(cat /run/nginx.pid)
```

注意：部分环境 `systemctl reload nginx` 可能因 PrivateTmp/`/tmp` 失败，可用 `nginx -t` + `kill -HUP`。

## 资源与安全

- 推荐起步：同机另有重服务时，为 CompriX 预留约 **+200MB RAM**（API+小缓冲池 MariaDB）。
- 生产务必设置独立的七个强种子账号密码、`JWT_SECRET` 和 DB 密码；关闭空 `SMTP` 时勿依赖 `DEV_OTP`。
- 禁止对本机执行会波及 Dify 的 `docker system prune -a` / 停无关容器。

## 附录：阿里云 CDN 配置（comprix.guiyuanengine.com）

1. **DNS**：云解析 DNS → `guiyuanengine.com` → 添加记录：主机记录 `comprix`，类型 `CNAME`，记录值先填 ECS 公网 IP 的 A 记录占位（CDN 添加域名后会换成 CDN 分配的 CNAME）。
2. **CDN 加速域名**：CDN 控制台 → 添加域名 `comprix.guiyuanengine.com`，业务类型「网页加速」，源站类型「IP」填 ECS 公网 IP，端口 80，加速区域按需。
3. **回源 HOST**：域名管理 → 回源配置 → 回源 HOST 设为 `comprix.guiyuanengine.com`（与 ECS nginx 的 `server_name` 一致）。
4. **HTTPS**：域名管理 → HTTPS 配置 → 上传/托管证书（可用免费证书或泛域名 `*.guiyuanengine.com`），开启强制跳转 HTTPS。
5. **DNS 切回**：把第 1 步的 `comprix` 记录改为 CDN 分配的 CNAME 值。
6. **缓存规则**：`/api/*`、`/uploads/*` 不缓存（CDN 缓存规则设为不缓存）；`/assets/*`、`/admin/assets/*`、`/partner/assets/*` 可长缓存。
7. 验证：`curl -I https://comprix.guiyuanengine.com/api/health` 返回 200 且无 CDN 缓存命中。
