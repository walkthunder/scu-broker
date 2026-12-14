## ADDED Requirements

### Requirement: Admin 可集中管理四类账号
系统必须在后台“用户管理”下提供账号管理页面，允许 `admin` 查看、创建和维护客户、供应商、Broker 与 Admin 账号。`broker`、`customer` 和 `partner` 不得访问该页面或调用对应管理 API。供应商账号使用 `partner` 角色；新建客户或供应商账号可以暂不绑定企业资料。

#### Scenario: Admin 查看账号列表
- **WHEN** Admin 打开账号管理
- **THEN** 系统展示未删除账号的姓名、邮箱、手机号、账号类型和创建时间
- **AND** 列表不展示密码或密码散列

#### Scenario: 非 Admin 访问账号管理
- **WHEN** 非 Admin 访问账号管理页面或调用其 API
- **THEN** 页面不提供该菜单，API 拒绝请求

#### Scenario: Admin 创建账号
- **WHEN** Admin 提交有效姓名、客户/供应商/Broker/Admin 类型、至少一个登录方式和初始密码
- **THEN** 系统创建相应角色账号并对密码进行安全散列
- **AND** 客户类型映射为 `customer`，供应商类型映射为 `partner`
- **AND** 新账号可以保持未绑定状态

### Requirement: Admin 可编辑账号资料并重置密码
Admin 必须能够修改未删除账号的姓名、邮箱和手机号，并设置新密码。账号角色及企业绑定不得由该页面修改。

#### Scenario: 修改账号资料
- **WHEN** Admin 提交有效的姓名和联系方式
- **THEN** 系统保存资料
- **AND** 邮箱和手机号不得与其他账号（含已删除账号）重复
- **AND** 邮箱与手机号至少有一个非空

#### Scenario: 重置密码
- **WHEN** Admin 为未删除账号提交符合统一密码安全策略的新密码
- **THEN** 系统更新密码散列
- **AND** API 不返回密码或密码散列

### Requirement: Admin 可逻辑删除账号并立即撤销认证
Admin 必须能够逻辑删除未删除账号。删除只写入 `deleted_at`，保留用户记录及历史业务关联；被删除账号不得登录，已有 JWT 在下一次受保护请求时必须失效。删除的邮箱和手机号继续保留并参与唯一性校验。

#### Scenario: 删除普通账号
- **WHEN** Admin 确认删除客户、供应商、Broker 或 Admin 账号
- **THEN** 系统记录 `deleted_at` 并从普通账号列表中隐藏该账号
- **AND** 用户记录和历史业务关联 ID 保持不变
- **AND** 该账号无法新登录，已有 JWT 请求被拒绝

#### Scenario: 防止管理员锁定系统
- **WHEN** Admin 尝试删除当前登录账号或最后一个未删除 Admin 账号
- **THEN** API 拒绝删除并说明原因
- **AND** 账号保持有效

#### Scenario: 删除账号后尝试复用登录方式
- **WHEN** 创建或编辑其他账号时提交已被删除账号占用的邮箱或手机号
- **THEN** API 拒绝该请求
