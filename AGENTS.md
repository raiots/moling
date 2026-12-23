# 工程约束

先读 [交接书](docs/brief.md) 和 [设计记录](docs/DESIGN.md)。保留已有 Git 历史和图标。仅限本机演示，禁止推送、公开部署或导入真实资料。

## 命令和边界

- 根目录执行 `make setup`、`make dev`。开发页 127.0.0.1:5173，Go 127.0.0.1:8080。停止开发服务后，`make run` 构建并由 Go 在 8080 托管页面和 API。`make build` 单独生成 `bin/kb` 与 `web/dist`。
- 数据目录默认是 `.kb-data`，可用 `KB_DATA_DIR` 指定独立目录，每个目录只运行一个服务进程。停服后 `make reset-demo` 删除默认目录的七份演示副本、审批日志、初始化标记与未完成的批次记录，保留另建文稿、随记、自定义目录和浏览器偏好。
- `cmd/kb` 组装配置，`internal/httpapi` 管理路由、缓存、请求限制和 ETag，`internal/store` 校验并原子替换快照。仅缺失文件可从 `fixtures` 复制到 `.kb-data`。保留损坏文件，版本冲突返回 412。
- `web/src` 下 app 管页面，editor 管 Tiptap 事务与选区，review 管只读润色，domain 放无 React、无 DOM 的纯逻辑，data 管 HTTP，styles 定义全局令牌，组件用 CSS Modules。按需建目录。
- 文件长度实行分层上限与静态检查：`AGENTS.md` ≤ 200 行；生产源码（`.go` / `.ts` / `.tsx` / `.css`）建议 300 行内按职责自然内聚，硬上限 500 行（由 ESLint 与 `make test` 检查）；测试文件不设 200 行硬限，按功能模块组织，超过 800 行给提醒。测试禁 Mock，采用纯函数或真实文件、服务及浏览器集成测试。前端端到端测试在 `web/tests/e2e`。
- 运行日志、CI 步骤、脚本输出、测试名称与诊断信息及 Git 提交信息统一使用英文。
- Git 提交信息采用 Conventional Commits（`feat|fix|refactor|docs|chore|ci|test|style|perf(scope): <imperative English summary>`），禁止中文提交标题与阶段数字前缀，由 `scripts/check-guardrails.sh` 自动检查。

## 不变量

1. 每篇活跃稿只用一个人工编辑器。禁止用切换 key、逐键 setContent 或重建实例切换视图。视图切换保持选区、阅读位置、撤销栈和版本。StarterKit v3 内含 Link、Underline、UndoRedo、ListKeymap、TrailingNode，避免重复注册。
2. 人工 Tiptap JSON 是唯一编辑快照，Markdown 同版单向派生。AI 固定批次只读，独立渲染，禁止进入原稿、人工撤销记录、人工剪贴板或人工导出。审批事件另存。仅提交人工字段，412 时保留未保存稿。
3. 用 UniqueID 维护顶层段落稳定 ID，禁止按位置、相似度或摘要猜配。先按 ID 关联，再比较 digest。改 p3 仅使 p3 过期，歧义待重新关联。空白稿的空 content 由编辑器加载时补首个可输入段落。
4. 摘要按段内节点顺序构造数组。文本为 `["text",原文,标记数组]`，硬换行为 `["hardBreak"]`，行内公式为 `["inlineMath",latex]`，保留 LaTeX 源码。标记按类型升序，普通标记为 `[类型]`，链接为 `["link",href,title或null]`。排除节点 ID、界面属性和来源标记 `externalPaste`，合并去除来源后格式相同的相邻文本，保留原始空白，无 Unicode 折叠。紧凑 JSON 不转义 HTML 字符，U+2028、U+2029 写为 `\u2028`、`\u2029`。无末尾换行的 UTF-8 字节取 SHA-256，前缀 `sha256:` 加小写十六进制。纯文本为 `[["text","原文",[]]]`。
5. 物理存储按稳定 `docId` 扁平存放，逻辑页面层级（`parentId`、`sortOrder`）与磁盘目录解耦；跨层级拖拽或重命名不得搬迁物理路径或破坏 `cite`/润色引用。`memo` 永不转为 `doc` 且不进入目录树，基于随记创作通过 `cite` 绑定原 `memo` 的 `docId`。未确认的 AI 文档不得绕过审批直接修改主目录树。

## 验收与质量左移（Shift-Left）

- **质量左移原则**：开发新功能前，先列出易出错的高风险边界并将其写为可复现的自动化单测或集成用例（禁 Mock），与实现同步验证、持续回归。后续页面树、随记与审批开发须前置覆盖：三级及跨级拖拽与子树移动、成环与超深拒绝、并发移动 412 冲突、移动后引用与历史连续性、`memo` 禁入树与禁转 `doc`、AI 收件箱确认前主树隔离。
- 每轮运行 `make ci`，依次完成工程约束、含竞态检测与历史兼容性的 `make test`、生产构建和全量 `make e2e`。在 `web/` 可执行 `pnpm deadcode` 单查未使用文件、依赖与导出。历史基线维护见 [CI 说明](docs/CI_GUARDRAILS.md)。
- 大版本发布前运行 `make release-check`。完整 CI 通过后，复用同一生产构建单独复测 `web/tests/e2e/release.spec.ts`。使用全新临时目录和独立 Go 进程，确认重启恢复、资源一致性、页面和控制台零错误。截图写入 `bin/14-release/`。
- 编辑与阅读阶段检查中文输入、格式、危险粘贴、拆并段、移动与撤销、重复段落、三档阅读模式、跨段复制和来源隔离。真实输入法未测时单列说明。
- 在 375、768、1440 px 检查长文、深色、键盘焦点、滚动与遮挡。按交接书第 7 节留存真实截图和复测记录。Chromium 测试使用 18173 和 18174 端口，巡检图写入 `bin/04-verify/`，选定截图归档到 `docs/screenshots/`。另行人工验证系统中文输入法、实体触屏与软键盘。
