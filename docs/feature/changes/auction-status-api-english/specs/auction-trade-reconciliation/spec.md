## ADDED Requirements

### Requirement: 拍卖交易状态通过 API 使用英文代码
拍卖交易生命周期状态在前后端 API 请求与响应中必须使用稳定的英文代码，包括 JSON 接口和交易 CSV 导出中的状态值。状态代码与现有中文数据库值一一对应；数据库存储和业务状态流转规则保持不变。Admin 与 Customer 页面继续显示中文状态文案，并使用英文代码筛选和提交状态。

| 数据库存储值 | API 状态代码 |
| --- | --- |
| 待开拍 | `pending_auction` |
| 竞价中 | `bidding` |
| 已成交 | `sold` |
| 流拍 | `unsold` |
| 已付款 | `paid` |
| 已交付 | `delivered` |
| 使用中 | `in_use` |
| 待核销 | `pending_writeoff` |
| 已核销 | `written_off` |
| 已结算 | `settled` |
| 已取消 | `cancelled` |
| 已退款 | `refunded` |
| 争议 | `disputed` |

#### Scenario: 查询或筛选拍卖交易
- **WHEN** 前端读取拍卖交易列表、详情、公开标的或状态事件
- **THEN** 响应中的交易 `status`、`dispute_from_status` 以及事件 `from_status` 和 `to_status` 使用上述英文代码
- **AND** 交易 CSV 导出中的状态列使用上述英文代码
- **AND** 以英文代码调用状态筛选时，API 按对应数据库状态筛选
- **AND** 前端将英文代码呈现为对应中文状态文案

#### Scenario: 获取允许的状态转换
- **WHEN** 前端读取拍卖交易状态转换表
- **THEN** 转换表的状态键和目标状态值均使用上述英文代码
- **AND** 转换关系与现行状态机一致

#### Scenario: 提交状态转换或更正
- **WHEN** 运营提交状态转换或更正拍卖交易状态
- **THEN** 请求中的 `to_status` 或 `corrected_status` 必须使用上述英文代码
- **AND** API 将代码转换为既有数据库值后执行现行校验、状态流转和事件记录
- **AND** 写操作响应及后续事件读取继续使用英文代码
- **AND** 未知或中文状态值被拒绝

#### Scenario: 用量核销返回交易状态
- **WHEN** 运营完成拍卖交易用量核销
- **THEN** 响应中的交易 `status` 使用上述英文代码
- **AND** 用量记录自身的 `status` 仍使用其既有枚举
