# 设计：OSS 上传存储

## 实现选择

- 使用阿里云官方 Node.js OSS SDK `ali-oss`，由 API 创建服务端客户端。
- 生产 ECS 使用阿里云 `@alicloud/credentials` 的 `ecs_ram_role` 凭证，SDK 从实例元数据获取并刷新 STS 临时凭证；本地开发使用仅存于未跟踪 `.env` 的专用 RAM 用户凭证。
- Multer 改用内存存储，沿用各路由当前大小上限；校验业务记录及权限后，再将 Buffer 上传到 OSS。
- object key 采用 `{dev|prod}/{业务类型}/{随机 UUID}-{安全文件名}`，不接受客户端指定 key。
- OSS ACL 不由应用改写，沿用 Bucket 的访问策略；API 现有 `/uploads/` 路径作为读取代理保留。
- `/uploads/` 先由本地静态目录处理旧文件，未命中时再由 OSS 代理处理新文件。
- 拍卖附件的专用下载 API 继续先执行现有归属/可见性校验，再读取 OSS；旧 key 仍从本地目录读取。
- 若 OSS 写入成功但业务记录保存失败，尽力删除刚写入的对象，避免孤儿文件。

## 配置

| 变量 | 值/说明 |
|---|---|
| `OSS_BUCKET` | `admin-prod-files` |
| `OSS_REGION` | `oss-cn-shanghai` |
| `OSS_CREDENTIAL_MODE` | 本地 `static`；ECS 生产 `ecs_ram_role` |
| `OSS_ECS_ROLE_NAME` | 可选；指定 ECS 实例 RAM 角色名称，留空时由 SDK 自动发现 |
| `OSS_ACCESS_KEY_ID` | 仅本地开发使用的 RAM 用户 AccessKey ID |
| `OSS_ACCESS_KEY_SECRET` | 仅本地开发使用的 RAM 用户 AccessKey Secret |

`NODE_ENV=production` 默认选择 `prod/` 和 `ecs_ram_role`；其他环境默认选择 `dev/` 和 `static`。`OSS_UPLOAD_PREFIX` 可显式覆盖对象前缀；Docker Compose 本地开发固定使用 `dev/` 与 `static`。ECS 实例必须绑定仅包含所需 OSS 对象权限的 RAM 角色。长期凭证不写入 ECS `.env` 或 GitHub 前端构建变量。

## 运行条件

运行身份需要对该 Bucket 对应前缀授予对象写入、读取及失败清理所需权限。生产部署前需在阿里云将 RAM 角色绑定到 ECS 并验证该授权；本变更不执行云端 Bucket 或 RAM 变更。
