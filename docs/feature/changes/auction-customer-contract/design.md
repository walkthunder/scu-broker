# 设计：拍卖客户合同

- 后台通过 `POST /api/uploads` 上传合同；接口仅允许 Admin/Broker，并将文件写入私有的 OSS `auction/` 分类目录。
- 文件限制为 10 MB，接受 `.doc`、`.docx`、`.pdf`、`.jpg`、`.jpeg`、`.png`、`.gif`、`.webp`。
- 状态转换请求可携带上传接口返回的对象 key、文件名和 MIME 类型。仅“已成交”转换可以接收该字段。
- 合同写入现有 `auction_attachments`，类型为 `customer_contract`，并关联本次状态事件；无需新增数据库列。
- 合同标记为非客户可见。通用 `/uploads` 读取代理拒绝直接读取 `auction/` 对象，下载继续使用拍卖附件专用接口的授权校验。
