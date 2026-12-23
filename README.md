<img src="assets/icon.svg" width="64" height="64" alt="">

# Moling

个人知识库的本地演示。首次打开进入空白稿，回访恢复上次文稿。通过左侧文稿目录打开《机翼载荷反演笔记》。示例默认以「对照」打开。润色来自固定演示批次，未接入实时模型。

## 启动

从仓库根目录运行。使用 Go 1.27、Node.js 26、pnpm 12.16.1、GNU Make 和 Bash 4.3 以上版本。开发验证环境为 Linux、Go 1.27.5 和 Node.js 26.13.0。首次安装需要访问软件包仓库，Playwright 会优先复用本机 Chromium 1254 缓存。

```sh
make setup
make dev
```

浏览器打开 [开发页](http://127.0.0.1:5173)。Vite 将 `/api` 和 `/healthz` 转发至 Go 服务 `127.0.0.1:8080`。按 Ctrl+C 关闭两者。

要本地查看生产构建，先停止开发服务，再运行以下命令。

```sh
make run
```

打开 [本地演示](http://127.0.0.1:8080)。Go 直接提供构建后的前端及 API。单独执行 `make build` 生成 `bin/kb` 与 `web/dist`，之后可在仓库根目录执行 `./bin/kb`。演示服务未鉴权，仅限本机使用。

选中文字可用浮动工具条设置格式，Alt+F10 聚焦工具条，Esc 收起。Ctrl/⌘+K 编辑链接，Ctrl/⌘+S 立即保存，Ctrl/⌘+\ 开关目录。停止编辑约 800 毫秒后自动保存。侧栏底部的「设置」可切换主题。文稿右上角的「更多操作」仅提供「导出 Markdown」，下载当前人工稿。目录行菜单可归档页面及其子页，保留磁盘快照。版本冲突时保留当前页面的本地稿，可先下载再选择强制保存或加载服务端最新版本。

右上角的三档开关按文稿记住「只看我」「对照」「只看 AI」。点击图标或横向拖动即可切换。用 Tab 聚焦开关后，左右方向键循环选择，Home 和 End 跳到首尾两档。修改示例第三段后，可在「基于旧稿」旁查看旧版。所有模式下，人工 Markdown 只取当前原稿。

## 数据与接口

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `KB_ADDR` | `127.0.0.1:8080` | 仅允许 localhost 或回环 IP 与数字端口，开发代理按默认端口配置 |
| `KB_DATA_DIR` | `.kb-data` | 独立可写副本，同一目录仅运行一个服务进程 |
| `KB_FIXTURES_DIR` | `fixtures` | 只读初始样例 |
| `KB_WEB_DIST_DIR` | `web/dist` | 静态构建目录 |

首次启动时创建七份演示副本。损坏文件会保留并返回 500，先备份再检查。停止服务后运行 `make reset-demo` 会删除默认目录中的七份演示副本（`draft`、`sample`、`wing-modes`、`sensor-grid`、`memo-1`、`memo-2`、`ai-inbox-1`）、审批日志、初始化标记、未完成的批次记录，丢弃样例的本地修改。下次启动重新复制样例。另建的文稿和随记、自定义目录与浏览器记录的上次文稿、阅读模式和主题均保留。

- [健康检查](http://127.0.0.1:8080/healthz)、[文稿摘要列表](http://127.0.0.1:8080/api/docs)、[空白稿](http://127.0.0.1:8080/api/docs/draft)和[润色样例](http://127.0.0.1:8080/api/docs/sample)均使用 GET。
- `PUT /api/docs/{id}/human` 原样携带 GET 返回的带引号 ETag 作为 `If-Match`。JSON 仅传 `schemaVersion: 1`、`title`、`humanDoc` 和由客户端同版派生的 `humanMarkdown`，上限 2 MiB。服务端按标题与正文重新派生 Markdown，不一致返回 400。成功返回新快照及 ETag。缺少条件头返回 428，冲突返回 412 和当前版本，此时保留本地编辑。

## 验证

```sh
make test
make build
make e2e
```

`make test` 执行 Go 静态检查与集成测试、ESLint、TypeScript 和 Vitest。`make e2e` 会重新构建，在 `127.0.0.1:18173` 用独立临时数据运行 Chromium 测试，重启恢复用例另用 `127.0.0.1:18174`。Linux 需要具备 Chromium 运行库。布局与选区截图保存在 `web/test-results/`，阅读与验收截图保存在 `bin/04-verify/`，迭代前后截图见[设计记录](docs/DESIGN.md)。

## 演示范围与人工复测

M0 仅支持两篇演示稿和普通段落一对一润色。外部粘贴来源标记与润色灰阶用于阅读。M1 首先要为各写入入口统一身份、权限和审计，再引入审批与成稿。遇到 412 时，未保存稿留在当前页面，刷新或关闭前应先导出。

自动化使用 Chromium 组合输入事件和触屏模拟。仍需在系统中文输入法下验证选词、回车和连续撤销，在实体手机上验证长按、选区拖动、软键盘弹出与底部安全区。Firefox 和 Safari 尚未复测。

[交接书](docs/brief.md) · [工程约束](AGENTS.md) · [设计记录](docs/DESIGN.md)
