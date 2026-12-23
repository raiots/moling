<img src="assets/icon.svg" width="64" height="64" alt="">

# Moling

个人知识库的本地演示。首次打开进入空白稿，回访恢复上次文稿。通过左上目录或右上更多菜单打开《机翼载荷反演笔记》。示例默认以「对照」打开。润色来自固定演示批次，未接入实时模型。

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

选中文字可用浮动工具条设置格式，Alt+F10 聚焦工具条，Esc 收起。Ctrl/⌘+K 编辑链接，Ctrl/⌘+S 立即保存，Ctrl/⌘+\ 开关目录。停止编辑约 800 毫秒后自动保存。右上更多菜单可切换外观、设置聚焦效果、下载人工 Markdown。版本冲突时保留当前页面的本地稿，可先下载再选择强制保存或加载服务端最新版本。

右上角阅读模式菜单按文稿记住「只看我」「聚焦我」「对照」「聚焦 AI」「只看 AI」。在两种聚焦模式下，按住 Option / Alt 或触屏上的「按住对照」可临时看清两版。点击「聚焦 AI」中的原稿会切回「对照」并定位光标。修改示例第三段后，可在「基于旧稿」旁查看旧版。所有模式下，人工 Markdown 只取当前原稿。

## 数据与接口

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `KB_ADDR` | `127.0.0.1:8080` | Go 监听地址，开发代理按默认端口配置 |
| `KB_DATA_DIR` | `.kb-data` | 独立可写副本，同一目录仅运行一个服务进程 |
| `KB_FIXTURES_DIR` | `fixtures` | 只读初始样例 |
| `KB_WEB_DIST_DIR` | `web/dist` | 静态构建目录 |

第一次读取时创建对应副本。损坏文件会保留并返回 500，先备份再检查。停止服务后运行 `make reset-demo` 会删除默认目录中的 `draft.json` 与 `sample.json`，丢弃其中的本地修改。下次读取重新复制样例。自定义目录不受该命令影响。

- [健康检查](http://127.0.0.1:8080/healthz)、[文稿摘要列表](http://127.0.0.1:8080/api/docs)、[空白稿](http://127.0.0.1:8080/api/docs/draft)和[润色样例](http://127.0.0.1:8080/api/docs/sample)均使用 GET。
- `PUT /api/docs/{id}/human` 原样携带 GET 返回的带引号 ETag 作为 `If-Match`。JSON 仅传 `schemaVersion: 1`、`title`、`humanDoc` 和由客户端同版派生的 `humanMarkdown`，上限 2 MiB。成功返回新快照及 ETag。缺少条件头返回 428，冲突返回 412 和当前版本，此时保留本地编辑。

## 验证

```sh
make test
make e2e
```

前者执行 Go 静态检查与集成测试、ESLint、TypeScript 和 Vitest。后者重新构建，在 `127.0.0.1:18173` 用独立临时数据运行 Chromium 测试，重启恢复用例另用 `127.0.0.1:18174`，截图保存在 `web/test-results/`。Linux 需要具备 Chromium 运行库。

[交接书](docs/brief.md) · [工程约束](AGENTS.md) · [设计记录](docs/DESIGN.md)
