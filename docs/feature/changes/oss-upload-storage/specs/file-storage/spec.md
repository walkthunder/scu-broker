## ADDED Requirements

### Requirement: 现有上传文件写入阿里云 OSS
系统的订单附件、报价附件、拍卖附件、渠道成交凭证和交割凭证上传必须将文件内容写入配置的阿里云 OSS Bucket。上传成功后，业务记录保存 OSS object key 或可兼容现有客户端的 `/uploads/` 路径。

#### Scenario: 开发环境上传
- **WHEN** API 成功接收文件，且 `OSS_UPLOAD_PREFIX` 未配置、`NODE_ENV` 不是 `production`
- **THEN** 文件写入 `admin-prod-files` Bucket 的 `dev/` 前缀下
- **AND** API 使用服务端环境变量中的 OSS 凭证

#### Scenario: 正式环境上传
- **WHEN** API 成功接收文件，且 `OSS_UPLOAD_PREFIX` 未配置、`NODE_ENV=production`
- **THEN** 文件写入 `admin-prod-files` Bucket 的 `prod/` 前缀下
- **AND** API 使用服务端环境变量中的 OSS 凭证

#### Scenario: 显式指定上传环境目录
- **WHEN** API 配置 `OSS_UPLOAD_PREFIX=dev` 或 `OSS_UPLOAD_PREFIX=prod` 并成功接收文件
- **THEN** 文件写入对应前缀下，无论当前 `NODE_ENV` 值为何

#### Scenario: OSS 凭证未配置或上传失败
- **WHEN** OSS 凭证缺失，或 OSS 拒绝/无法完成上传
- **THEN** 上传请求返回统一 API 错误
- **AND** 不创建指向不存在文件的业务附件记录

#### Scenario: 上传文件名包含中文
- **WHEN** 用户通过 multipart 接口上传名称包含中文的文件
- **THEN** API、附件记录和下载响应保留原始中文文件名
- **AND** OSS 对象 key 仍使用安全文件名，不把客户端路径写入对象 key

### Requirement: OSS 文件读取兼容现有路径
现有 `/uploads/...` 文件路径必须继续可读取。新 OSS 文件通过 API 从 OSS 获取；切换前已保存在 ECS 本地目录中的文件继续由本地目录提供。

#### Scenario: 读取新上传文件
- **WHEN** 客户端读取指向 OSS object key 的 `/uploads/...` 路径
- **THEN** API 从配置的 OSS Bucket 返回对应文件内容

#### Scenario: 读取历史本地文件
- **WHEN** 客户端读取切换前已存在的 `/uploads/...` 文件
- **THEN** API 继续从原本地上传目录返回该文件

#### Scenario: 下载拍卖交易附件
- **WHEN** 客户通过拍卖交易附件下载接口读取附件
- **THEN** 系统先执行现有交易归属和附件可见性校验
- **AND** 校验通过后从 OSS 或历史本地目录流式返回文件

### Requirement: OSS 上传配置与环境隔离
OSS Bucket 和地域由 API 服务端配置；生产 ECS 必须使用绑定到实例的 RAM 角色获取并自动刷新 STS 凭证，本地开发可使用未跟踪环境文件中的专用 RAM 用户凭证。长期 AccessKey 不得进入生产 ECS 配置、版本库或前端构建产物。Bucket 为 `admin-prod-files`，地域为 `oss-cn-shanghai`。

#### Scenario: 生产环境使用 ECS 实例 RAM 角色
- **WHEN** API 以生产模式运行在已绑定 RAM 角色的 ECS 实例
- **THEN** API 从实例元数据获取 STS 凭证并访问 OSS
- **AND** 凭证 SDK 在凭证过期前自动刷新
- **AND** ECS 环境配置不需要长期 AccessKey

#### Scenario: 本地开发使用专用 RAM 凭证
- **WHEN** API 以本地开发模式运行且未配置 ECS 实例 RAM 角色
- **THEN** API 从未跟踪的服务端环境文件读取开发用 RAM 凭证
- **AND** 缺失凭证时返回明确的 OSS 配置错误
