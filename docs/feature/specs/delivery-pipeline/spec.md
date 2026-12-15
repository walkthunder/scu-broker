# 持续集成与发布

## Requirements

### Requirement: 版本 Tag 触发统一发布

GitHub Actions 必须在创建符合 `v主版本.次版本.修订版本` 格式的版本 tag 时运行统一部署 workflow。其他格式的 tag 不得发布任何项目。

#### Scenario: 创建有效版本 Tag

- **WHEN** 仓库创建如 `v0.0.12` 的 tag
- **THEN** 统一部署 workflow 使用该 tag 指向的提交执行发布范围检测
- **AND** 发布内容来自该 tag 指向的提交

#### Scenario: 创建无效格式 Tag

- **WHEN** 仓库创建不符合 `v数字.数字.数字` 的 tag
- **THEN** workflow 不得发布任何项目

### Requirement: 按版本间变更范围发布项目

发布 workflow 必须比较当前 tag 与最近的祖先版本 tag。首个版本 tag 发布全部五个项目；后续版本仅发布两 tag 之间变更路径对应的项目。项目路径映射为 `apps/api`、`apps/web-customer`、`apps/web-admin`、`apps/website` 和 `apps/web-partner`。

#### Scenario: 首个版本 Tag

- **WHEN** 当前 tag 之前不存在祖先版本 tag
- **THEN** customer、admin、website、partner 和 api 均执行发布

#### Scenario: 单个前端项目发生变化

- **WHEN** 两个版本 tag 之间只修改一个静态项目目录
- **THEN** workflow 只构建并同步该项目到其对应 OSS 目录
- **AND** 其他静态项目及 API 不执行部署

#### Scenario: API 发生变化

- **WHEN** 两个版本 tag 之间修改 `apps/api/**`
- **THEN** workflow 将 API 文件同步到 ECS 并重启 API 服务
- **AND** 未变化的静态项目不执行 OSS 同步

#### Scenario: 多个项目发生变化

- **WHEN** 两个版本 tag 之间修改多个项目目录
- **THEN** workflow 仅发布这些发生变化的项目

### Requirement: 静态项目发布到独立 OSS 目录

customer、admin、website 和 partner 必须分别构建并同步到对应 OSS 目录；每个项目沿用其生产构建路径配置。

#### Scenario: 发布静态项目

- **WHEN** 静态项目目录在本版本范围内发生变化
- **THEN** workflow 构建该项目并同步至 `oss://scu-broker-web/scu/<project>/`
- **AND** customer、admin、website、partner 分别映射至 `customer/`、`admin/`、`website/`、`partner/`

### Requirement: 保留 Nginx 配置发布

当版本间变更包含 `deploy/nginx-comprix.conf` 时，统一 workflow 必须通过现有 ECS 部署流程更新 Nginx 配置并执行配置检查及重载。

#### Scenario: 发布 Nginx 配置

- **WHEN** `deploy/nginx-comprix.conf` 在版本间发生变化
- **THEN** workflow 将配置同步到 ECS
- **AND** 只有在 `nginx -t` 成功后才重载 Nginx
