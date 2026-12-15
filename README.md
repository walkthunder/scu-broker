# CompriX（scu-broker）

算力 / Token **价格发现与 Broker 成交操作系统**，并延伸至价格指数、远期/预售对冲、交割与伙伴协作。原则：**人谈机记**——线下谈价，系统记状态、报价、财务与脱敏动态。

| 文档 | 用途 |
|------|------|
| **[docs/交付功能说明.md](docs/交付功能说明.md)** | **客户试用说明**（现网入口、账号、路径、边界） |
| **[docs/产品设计与需求.md](docs/产品设计与需求.md)** | **唯一**设计目标与需求（含规则与验收细则） |
| [docs/feature/changes/auction-trade-reconciliation/proposal.md](docs/feature/changes/auction-trade-reconciliation/proposal.md) | 拍卖交易查询与核销系统变更提案（待实施/验收；标的信息必填，订单信息在状态登记时填写） |
| [docs/feature/changes/auction-status-api-english/proposal.md](docs/feature/changes/auction-status-api-english/proposal.md) | 拍卖交易状态 API 使用英文代码，界面保留中文文案 |
| [docs/feature/changes/admin-master-data-soft-delete/proposal.md](docs/feature/changes/admin-master-data-soft-delete/proposal.md) | 客户、供应商和挂牌渠道支持 Admin 逻辑删除 |
| [docs/feature/changes/admin-account-management/proposal.md](docs/feature/changes/admin-account-management/proposal.md) | Admin 创建、维护和逻辑删除客户/供应商/Broker/Admin 账号 |
| [docs/feature/changes/strong-password-policy/proposal.md](docs/feature/changes/strong-password-policy/proposal.md) | 统一密码复杂度并安全初始化预设账号密码 |
| [docs/feature/changes/customer-contract-customer-access/proposal.md](docs/feature/changes/customer-contract-customer-access/proposal.md) | 客户查看所属拍卖交易的客户合同 |
| **[docs/测试说明.md](docs/测试说明.md)** | 三端页面接口覆盖矩阵、缺口与跑测方式 |
| [deploy/README.md](deploy/README.md) | 生产部署、访问地址、脚本 |
| [docs/TEAM_STANDARDS.md](docs/TEAM_STANDARDS.md) | 提交与扫描规范 |

## 结构

```
apps/api           Express + Sequelize + MySQL / MariaDB
apps/web-customer  Vue3 + Tailwind（客户交易与标的列表）
apps/web-admin     Vue3 + Element Plus（Broker/Admin）
apps/web-partner   Vue3 + Element Plus（供给伙伴门户）
apps/website       Vue3 + TypeScript + Tailwind（营销官网）
deploy/            生产 Nginx / systemd / 低内存 MariaDB 片段
docker-compose.yml 本地 MySQL + API + Nginx
docs/              产品设计与需求、开发规范
plane/             Plane 台账
```

资金与价格：**Ledger** 管 FRD 衍生品可用/冻结；**Payment** 管 RFQ 订单应收应付。结算价以价格公告双人复核为准。详见 [docs/产品设计与需求.md](docs/产品设计与需求.md)。

## 访问地址

### 现网（2026-12-12 实测，根路径部署）

| 入口 | URL |
|------|------|
| 客户前台 | https://comprix.guiyuanengine.com/ |
| 管理后台 | https://comprix.guiyuanengine.com/admin/ |
| 伙伴门户 | https://comprix.guiyuanengine.com/partner/ |
| API 健康检查 | https://comprix.guiyuanengine.com/api/health |

现网由 GitHub Actions 版本发布 workflow（`.github/workflows/release-deploy.yml`）发布：创建 `v主版本.次版本.修订版本` 格式的 tag 后，workflow 按该版本与上一个祖先版本 tag 之间的项目路径变化选择性发布；首次发布会同步五个项目。customer、admin、website、partner 静态资源经 CDN 回源 OSS，API 同步到 ECS 并由 PM2 重启；详见 [deploy/README.md](deploy/README.md)「环境二」。旧环境地址仅作历史参考，旧域名 `computx.webinfra.cloud` 已不可访问。

### 旧环境（已停用，路径前缀 `/scu`）

| 入口 | URL |
|------|------|
| 客户前台 | https://computx.webinfra.cloud/scu/ |
| 管理后台 | https://computx.webinfra.cloud/scu/admin/ |
| 伙伴门户 | https://computx.webinfra.cloud/scu/partner/ |
| API 健康检查 | https://computx.webinfra.cloud/scu/api/health |

### 本地开发

| 入口 | URL |
|------|------|
| 客户前台 | http://localhost:5173/ |
| 管理后台 | http://localhost:5174/admin/ |
| 伙伴门户 | http://localhost:5175/partner/ |
| 营销官网 | http://localhost:5176/ |
| API | http://localhost:3000/api/health |
| Docker 一键 | http://localhost:8080/ 与 http://localhost:8080/admin/ |

## 试用账号

预设账号密码不再写入仓库或文档。由部署者通过密码管理器为各账号生成不同密码，配置到未跟踪的 `apps/api/.env`，再私下发放给对应使用者：

| 角色 | 账号 | 环境变量 | 说明 |
|------|------|----------|------|
| 客户买方 | `buyer@comprix.local` | `SEED_BUYER_PASSWORD` | 前台邮箱登录；已开通交割白名单 |
| 客户卖方 | `seller@comprix.local` | `SEED_SELLER_PASSWORD` | 同上 |
| Admin | `13800000000` | `ADMIN_PASSWORD` | 后台；前台亦可用手机号登录 |
| Broker | `13800000001`、`13800000002`、`13800000003` | 对应 `SEED_BROKER_1/2/3_PASSWORD` | 后台 |
| 供给伙伴 | `partner@comprix.local` / `13900002001` | `SEED_PARTNER_PASSWORD` | 伙伴门户 / 后台登录 |
| 演示注册 | 任意邮箱 | 验证码 | 开发环境未配 SMTP 时默认 `123456` |

密码至少 12 个字符，包含大写字母、小写字母、数字和特殊字符，不含空白字符，且不超过 72 个 UTF-8 字节。首次创建预设账号时必须配置对应密码；普通 `db:seed` 会保留已存在账号的密码。要轮换现有预设账号，在 API 目录执行 `npm run db:rotate-seed-passwords`，该命令会一次性更新全部七个预设账号的密码。

客户登录支持**邮箱或手机号** + 密码；注册 / 忘记密码走邮件验证码。

## 本地开发

```bash
# 1) MySQL
docker compose up -d mysql

# 2) API（:3000）
cp apps/api/.env.example apps/api/.env
# 首次创建预设账号前，在 apps/api/.env 配置七个互不相同的强密码变量
cd apps/api && npm install && npm run db:seed && npm run dev

# 3) 客户前台 http://localhost:5173
cd apps/web-customer && npm install && npm run dev

# 4) 管理后台 http://localhost:5174/admin/
cd apps/web-admin && npm install && npm run dev

# 5) 伙伴门户 http://localhost:5175/partner/
cd apps/web-partner && npm install && npm run dev

# 6) 营销官网 http://localhost:5176
cd apps/website && npm install && npm run dev
```

生产 ECS 使用实例 RAM 角色获取并自动刷新 OSS 临时凭证，无需在服务器保存长期 AccessKey。本地开发不在 ECS 上，OSS 上传需在 `apps/api/.env` 配置独立、低权限的开发 RAM 凭证；Docker Compose 启动 API 时也会读取该文件。不要提交密钥。

前台：指数、现货挂单、持仓/预售、权益、控制台、账单、账号。后台：价格发现、指数、远期、认购认沽、CRM、交割、风控、伙伴。

## 已落地能力（摘要）

- **客户**：标的列表、询价成交、指数、远期/预售、权益、控制台、交割意愿；登录后默认进入标的列表，Element Plus 控件使用简体中文
- **后台**：价格引擎双人发布、挂单/RFQ、远期结算、权益、交割、CRM、风控作业  
- **伙伴**：入驻、产能、渠道成交、凭证  
- **文件上传**：订单/报价/拍卖附件与交割凭证写入 OSS `admin-prod-files`（华东 2 / 上海）；开发环境使用 `dev/`，正式环境使用 `prod/`。上传附件保留原始中文文件名。生产 ECS 通过实例 RAM 角色获取临时凭证，本地开发使用独立凭证。配置见 `apps/api/.env.example` 与 [生产部署说明](deploy/README.md)。
- **客户合同**：后台将拍卖交易登记为“已成交”时可选上传 Word、PDF 或图片格式合同，经 `/api/uploads` 写入 OSS；运营和该交易所属客户可在交易详情查看、下载，供应商及其他客户不可访问。
- **测试**：`npm test` / 页面接口矩阵见 [docs/测试说明.md](docs/测试说明.md)；沙盘 `npm run sandbox:forward`

拍卖交易查询与核销正在按提案实施：客户系统 `/listings` 允许所有已登录角色查看所有未取消交易的公开标的字段（包括竞价方式与使用期），不展示卡型且公开接口不返回卡型；拍卖交易数据库不存储卡型字段。“我的交易”对客户按当前客户账号归属，对供应商伙伴账号按绑定供应商归属，并限制详情、动态、附件、用量、结算和导出访问范围。供应商伙伴在客户系统中只显示标的列表和“我的交易”。Admin/Broker 可在“用户管理”下维护客户资料、绑定多个客户账号并管理供应商；一个账号最多绑定一个客户或一个供应商；供应商支持绑定未绑定伙伴账号、为供应商创建伙伴账号及解绑。客户名称和供应商名称分别在各自资料内去重（去除首尾空格、忽略英文字母大小写），两类资料之间允许同名。拍卖交易新增可空的客户企业归属字段，本期不接入客户交易权限。供应商资料单价与交易结算单价分开保存：供应商资料字段目前只展示和维护，现有结算仍使用交易自身的单价字段。旧挂牌表和管理接口因仍供运营端使用而保留。后台新建交易填写标的基本信息，竞价方式、使用期（月）必填，并可录入备注；起拍价、成交价和付款金额允许为零，最多两位小数，整数部分最多 12 位，且成交价和付款金额必须严格大于起拍价。订单信息通过状态登记录入，初始状态固定为待开拍，登记“已成交”时必须落实客户账号与供应商，登记状态抽屉展示已登记的成交、付款、交付及开始使用信息供核对，列表展示最近一次状态修改时间；进入“已核销”后隐藏“登记状态”按钮，“已结算”经专用结算确认流程登记。金额输入和后台详情展示使用千分位并标注元。拍卖交易 API 与导出中的状态值使用英文代码（如 `pending_auction`、`sold`、`written_off`），界面仍显示中文标签，状态值在 API 边界映射至现有数据库值。访问权限细节见 [拍卖交易访问权限变更](docs/feature/changes/authenticated-auction-access/proposal.md)，交易主流程见 [OpenSpec 变更包](docs/feature/changes/auction-trade-reconciliation/proposal.md)，英文状态约定见 [状态 API 变更提案](docs/feature/changes/auction-status-api-english/proposal.md)。

客户系统“我的交易”列表和详情展示客户与供应商名称，并优先使用关联资料名称、在关联资料缺失时回退到交易名称快照；供应商视图仅显示已脱敏的客户名称。

## 功能测试

```bash
cd apps/api && npm run db:seed && npm run test:functional
# 或仓库根目录: npm test
```

覆盖矩阵与缺口：[docs/测试说明.md](docs/测试说明.md)。

## Docker 一键（本地）

```bash
cd apps/web-customer && npm run build
cd ../web-admin && npm run build
cd ../.. && docker compose up -d --build
```

## 生产部署

详见 **[deploy/README.md](deploy/README.md)**。摘要：

```bash
VITE_BASE=/scu/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-customer
VITE_BASE=/scu/admin/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-admin
VITE_BASE=/scu/partner/ VITE_API_BASE=/scu/api npm run build --prefix apps/web-partner
```

- 静态：`/opt/scu-broker/www/scu/`（含 `admin/`、`partner/`）  
- API：`scu-api`，端口 **3010**，`PUBLIC_PATH_PREFIX=/scu`  
- DB：主机 MariaDB 库 **`comprix`**（与同机其它库隔离）  
- Nginx：仅追加 `/scu*` location  
