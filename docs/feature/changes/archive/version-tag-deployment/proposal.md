# 版本 Tag 发布工作流

## 背景与动机

仓库当前有多个 GitHub Actions workflow，分别处理生产部署、草稿分支、API 和营销官网。它们重复维护 OSS 上传和 API 同步逻辑，触发方式也不统一，容易造成发布范围与代码变更不一致。

## 变更范围

- 将仓库部署入口整合到单个 GitHub Actions workflow。
- 创建格式为 `v主版本.次版本.修订版本` 的 tag 时触发发布。
- 首个版本 tag 发布五个项目；后续版本 tag 比较最近的祖先版本 tag，只发布期间发生变化的项目。
- `apps/web-customer`、`apps/web-admin`、`apps/website`、`apps/web-partner` 分别构建并同步到各自 OSS 目录。
- `apps/api` 变更时同步到 ECS 并重启 API 服务。
- 保留 `deploy/nginx-comprix.conf` 变更时的 ECS Nginx 部署。
- 删除旧的分散 workflow，避免同一代码变更触发重复部署。

## 目标

- 五个项目共享一个版本 tag 发布入口。
- 发布范围由路径变化决定，互不相关的前端项目不会被重建或覆盖。
- API 发布继续使用 ECS 上已有的 PM2 运行配置及 GitHub Secrets。
- 静态项目继续使用当前 OSS Bucket、目录和各自的 `VITE_BASE` 配置。

## 非目标

- 不改变应用构建命令、API 运行方式、OSS Bucket/对象目录或生产环境配置。
- 不在此变更中调整 ECS、Nginx、数据库或 OSS 权限。
- 不改变应用代码及业务行为。

## 影响的能力

- 持续集成与生产部署
- CompriX 五个应用的版本发布
