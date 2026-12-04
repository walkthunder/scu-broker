# 客户前端界面

## Requirements

### Requirement: Element Plus 控件使用简体中文

客户前端必须为 Element Plus 控件提供简体中文 locale。

#### Scenario: 打开客户侧日期选择器

- **WHEN** 客户在前端打开日期或时间选择控件
- **THEN** 控件的月份、星期及操作文案使用简体中文
- **AND** 控件仍按既有格式返回日期或时间值

### Requirement: 交易详情返回按钮 hover 状态不显示背景

客户在交易详情页 hover“返回”按钮时，按钮背景必须保持透明，文字和箭头图标使用强调色。

#### Scenario: Hover 交易详情返回按钮

- **WHEN** 客户将鼠标悬停在交易详情页的“返回”按钮上
- **THEN** 按钮背景保持透明
- **AND** 按钮文字和箭头图标变为强调色
