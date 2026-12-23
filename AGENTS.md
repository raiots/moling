# 工程约束

先读 [交接书](docs/brief.md) 和 [设计记录](docs/DESIGN.md)。保留已有 Git 历史和图标。仅限本机演示，禁止推送、公开部署或导入真实资料。

## 命令和边界

- 根目录执行 `make setup`、`make dev`。开发页 127.0.0.1:5173，Go 127.0.0.1:8080。`make build` 生成生产构建，`make run` 构建并启动 Go。停服后 `make reset-demo` 丢弃默认演示副本。
- `cmd/kb` 组装配置，`internal/httpapi` 管理路由、缓存、请求限制和 ETag，`internal/store` 校验并原子替换快照。仅允许 draft 和 sample。仅缺失文件可从 `fixtures` 复制到 `.kb-data`。保留损坏文件，版本冲突返回 412。
- `web/src` 下 app 管页面，editor 管 Tiptap 事务与选区，review 管只读润色，domain 放无 React、无 DOM 的纯逻辑，data 管 HTTP，styles 定义全局令牌，组件用 CSS Modules。按需建目录。
- 单个手写文件尽量 ≤ 200 行，按职责拆分。测试禁 Mock，采用纯函数或真实文件、服务及浏览器集成测试。前端端到端测试在 `web/tests/e2e`。

## 不变量

1. 每篇活跃稿只用一个人工编辑器。禁止用切换 key、逐键 setContent 或重建实例切换视图。视图切换保持选区、阅读位置、撤销栈和版本。StarterKit v3 内含 Link、Underline、UndoRedo、ListKeymap、TrailingNode，避免重复注册。
2. 人工 Tiptap JSON 是唯一编辑快照，Markdown 同版单向派生。AI 固定批次只读，独立渲染，禁止进入原稿、人工撤销记录、人工剪贴板或人工导出。审批事件另存。仅提交人工字段，412 时保留未保存稿。
3. 用 UniqueID 维护顶层段落稳定 ID，禁止按位置、相似度或摘要猜配。先按 ID 关联，再比较 digest。改 p3 仅使 p3 过期，歧义待重新关联。空白稿的空 content 由编辑器加载时补首个可输入段落。
4. 摘要按段内节点顺序构造数组。文本为 `["text",原文,标记数组]`，硬换行为 `["hardBreak"]`。标记按类型升序，普通标记为 `[类型]`，链接为 `["link",href,title或null]`。排除节点 ID 和界面属性，保留原始空白，无 Unicode 折叠。紧凑 JSON 不转义 HTML 字符，U+2028、U+2029 写为 `\u2028`、`\u2029`。无末尾换行的 UTF-8 字节取 SHA-256，前缀 `sha256:` 加小写十六进制。纯文本为 `[["text","原文",[]]]`。

## 验收

- 每轮运行 `make test`、`make build`、`make e2e`。验证健康检查、样例读取、生产托管、重启恢复、并发冲突和损坏保护。
- 编辑与聚焦阶段检查中文输入、格式、危险粘贴、拆并段、移动与撤销、重复段落、五种模式、跨段复制和来源隔离。真实输入法未测时单列说明。
- 在 375、768、1440 px 检查长文、深色、键盘焦点、滚动与遮挡。按交接书第 7 节留存真实截图和复测记录。
