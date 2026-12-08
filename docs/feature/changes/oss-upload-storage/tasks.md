# Tasks

- [x] 增加 OSS 配置和对象存储服务，生成 `dev/`、`prod/` 对象 key。
- [x] 将订单、报价、拍卖和 FRD 凭证上传改为写入 OSS。
- [x] 保留 `/uploads/` 对旧本地文件的读取，并代理读取新 OSS 文件。
- [x] 更新 API `.env.example`、ECS 初始化脚本及部署配置说明。
- [x] 让本地 Docker API 容器读取 `apps/api/.env` 中的 OSS 配置，并在缺少凭证时提示变量名。
- [x] 生产 ECS 接入实例 RAM 角色凭证，并由阿里云 Credentials SDK 自动刷新 STS Token。
- [x] 更新产品需求、根 README、AGENTS 和测试覆盖说明。
- [x] 将 multipart 上传文件名按 UTF-8 解析，保留中文原名。
- [ ] 为 ECS 绑定最小权限 RAM 角色，并完成生产上传、读取和删除验收；为本地开发配置独立的低权限 RAM 用户凭证后完成开发环境验收。
