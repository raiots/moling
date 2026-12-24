<img src="assets/icon.svg" width="64" height="64" alt="">

# Moling

个人知识库的本地演示。首次打开进入空白稿，回访恢复上次文稿。启用演示数据后，可通过左侧文稿目录打开《机翼载荷反演笔记》。示例默认以「对照」打开。润色来自固定演示批次，未接入实时模型。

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

打开 [本地演示](http://127.0.0.1:8080)。Go 直接提供构建后的前端及 API。单独执行 `make build` 生成 `bin/kb`、`bin/moling` 和 `web/dist`，之后可在仓库根目录执行 `./bin/kb`。默认回环地址免登录，演示数据仅限本机使用。

选中文字可用浮动工具条设置格式，Alt+F10 聚焦工具条，Esc 收起。Ctrl/⌘+K 编辑链接，Ctrl/⌘+S 立即保存，Ctrl/⌘+\ 开关目录。停止编辑约 800 毫秒后自动保存。侧栏底部的「设置」可切换主题。文稿右上角的「更多操作」可导出人工 Markdown，有 AI 内容时还可导出融合 Markdown。随记可在时间流中按「归档」，归档后退出时间流和搜索，保留原有引用。目录行菜单可归档页面及其子页，保留磁盘快照。版本冲突时保留当前页面的本地稿，可先下载再选择强制保存或加载服务端最新版本。

右上角的三档开关按文稿记住「只看我」「对照」「融合」。对照用 Git 风格的差异标记显示增删，融合稿依次展示未改动的原文、有效替换和续写，省略有效删除。点击图标或横向拖动即可切换。用 Tab 聚焦开关后，左右方向键循环选择，Home 和 End 跳到首尾两档。修改示例第三段后，可在「基于旧稿」旁查看旧版。所有模式下，人工 Markdown 只取当前原稿。

## Docker Compose 部署与自动发布

在仓库根目录运行 `cp .env.example .env`，将 `.env` 权限设为 `600`。填写高强度随机密码 `KB_ADMIN_PASSWORD`，或按示例中的命令生成 `KB_ADMIN_PASSWORD_HASH`，两项只填一项。容器内监听所有接口，缺少凭据时服务会拒绝启动。

```sh
docker compose up -d
docker compose ps
```

镜像和 Compose 默认设置 `KB_SEED_DEMO=false`。新卷首次启动时，文稿和随记列表为空。首次打开网页时，编辑器会创建一篇空白稿。需要七份演示样例时，在 `.env` 设置 `KB_SEED_DEMO=true` 后重新创建容器。关闭演示数据会保留已有文件。

在 [本机页面](http://127.0.0.1:8080) 登录。默认只向宿主机回环地址开放端口，数据保存在挂载到 `/data` 的命名卷。更新前备份数据，保留该卷。需要从源码构建时使用 `docker compose up -d --build`。

`MOLING_IMAGE` 默认跟随 `ghcr.io/raiots/moling:latest`，也可固定为 `ghcr.io/raiots/moling:vX.Y.Z`。自动更新任选一种方式。

- 运行 `docker compose --profile autoupdate up -d`，Watchtower 默认每 300 秒检查带更新标签的容器。该服务可通过 Docker 套接字管理宿主机上的容器，仅在信任该镜像时启用。
- 用 cron 或 systemd 定时器执行仓库内 `scripts/update-compose.sh` 的绝对路径。脚本拉取镜像成功后再更新服务，支持 `--compose-file 路径` 或 `COMPOSE_FILE` 指定配置。脚本默认等待容器通过健康检查，超时或检查失败时返回非零退出码。可在调用脚本时设置环境变量 `MOLING_WAIT_TIMEOUT`，默认值为 60 秒。

维护者将 `X.Y.Z` 换成实际版本号，执行 `git tag vX.Y.Z && git push origin vX.Y.Z` 触发发布，也可在 Actions 中选用已有标签。验证通过后，从 [GitHub Releases](https://github.com/raiots/moling/releases) 下载对应系统和架构的 `moling` 客户端或 `kb` 服务端压缩包，用 `SHA256SUMS.txt` 核对文件。解包后运行 `moling --version` 或 `kb -version` 查看版本。

仅最高稳定版本更新镜像的 `latest` 标签和 GitHub Release 的 Latest 标记。各 `X.Y` 系列仅由该系列最高稳定补丁版本更新。预发布标签如 `v1.2.3-rc.1` 只更新对应的完整镜像标签。

## 命令行客户端

`make cli` 单独构建 `bin/moling`。启动服务后，在浏览器「设置 → 访问令牌与 CLI 接入」创建 Agent 令牌。执行登录命令，在隐藏输入提示下粘贴令牌。

```sh
./bin/moling auth login --server http://127.0.0.1:8080
./bin/moling auth status --json
./bin/moling guide
./bin/moling tree
# The following examples use the local demo IDs.
./bin/moling get sample --format paragraphs --json
./bin/moling polish submit draft --insert --text '在空白稿上续写。'
./bin/moling polish submit sample --insert --after p1 --text '补充第一段的说明。'
./bin/moling get sample --format merged
./bin/moling cr create --title '整理笔记' --move draft:sample:0 --dry-run
```

`auth status` 与 `status` 分别显示服务端构建版本和 API 协议版本，JSON 字段为 `serverVersion` 和 `version`。`get --format` 支持 `md`、`paragraphs`、`merged` 和 `json`。续写默认追加到文末，可显式指定 `--end`，或用 `--before <blockId>`、`--after <blockId>` 定位段落，并可附加 `--digest <sha256:…>`。用 `--file <路径|->` 代替 `--text` 可从文件或标准输入读取 Markdown 或纯文本，按空行分段。批量 JSON 可直接用 `--file` 提交，各组单独指定操作和位置。

自动化可用 `--token-stdin` 或 `MOLING_TOKEN`。命令行拒绝明文 `--token`。默认凭据文件为 `~/.config/moling/config.json`，支持 `XDG_CONFIG_HOME` 和 `MOLING_CONFIG`。用 `--profile` 区分配置，`auth logout` 删除本地凭据。用 `schema` 查看命令和批量 JSON 格式。人工稿建议走 `polish submit`，删除建议加 `--delete`。退出码 6 时重新读取版本与摘要。[完整命令和退出码](docs/DESIGN.md#15-m1b-命令行客户端与跨端验证)。

## 数据与接口

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `KB_ADDR` | `127.0.0.1:8080` | 非回环地址必须配置管理员密码，开发代理按默认端口配置 |
| `KB_ADMIN_PASSWORD` | 空 | 管理员密码，设置后回环访问也需要登录。留空表示未配置，纯空白配置会阻止启动 |
| `KB_ADMIN_PASSWORD_HASH` | 空 | 与明文密码二选一。格式为 `sha256:<64 位十六进制>`，对密码原始 UTF-8 字节取 SHA-256，不追加换行。启动时拒绝空串哈希，登录时拒绝所有纯空白密码，保留有效密码的首尾空白 |
| `KB_DATA_DIR` | `.kb-data` | 独立可写副本，同一目录仅运行一个服务进程 |
| `KB_SEED_DEMO` | 本地 `true`，容器 `false` | 仅接受小写 `true` 或 `false`，控制样例初始化与缺失样例恢复 |
| `KB_FIXTURES_DIR` | `fixtures` | 只读初始样例 |
| `KB_WEB_DIST_DIR` | `web/dist` | 静态构建目录 |

浏览器登录会话有效期为 12 小时，退出登录或服务重启后失效。「设置 → 访问令牌与 CLI 接入」提供 Agent 令牌的创建和撤销，明文只在创建时返回。服务端在数据目录的 `tokens.json` 保存令牌哈希与管理信息，重置演示时保留。携带 Bearer 令牌的请求始终按令牌身份授权，身份可通过 `GET /api/auth/whoami` 核对。当前服务直接使用 HTTP，仅供本机演示。

启用演示数据后，首次启动时创建七份演示副本。损坏文件会保留并返回 500，先备份再检查。停止服务后运行 `make reset-demo` 会删除默认目录中的七份演示副本（`draft`、`sample`、`wing-modes`、`sensor-grid`、`memo-1`、`memo-2`、`ai-inbox-1`）、审批日志、初始化标记、未完成的批次记录，丢弃样例的本地修改。下次启用演示数据启动时重新复制样例。另建的文稿和随记、自定义目录与浏览器记录的上次文稿、阅读模式和主题均保留。

- [健康检查](http://127.0.0.1:8080/healthz)、[文稿摘要列表](http://127.0.0.1:8080/api/docs)、[空白稿](http://127.0.0.1:8080/api/docs/draft)和[润色样例](http://127.0.0.1:8080/api/docs/sample)均使用 GET。
- `PUT /api/docs/{id}/human` 原样携带 GET 返回的带引号 ETag 作为 `If-Match`。JSON 仅传 `schemaVersion: 1`、`title`、`humanDoc` 和由客户端同版派生的 `humanMarkdown`，上限 2 MiB。服务端按标题与正文重新派生 Markdown，不一致返回 400。成功返回新快照及 ETag。缺少条件头返回 428，冲突返回 412 和当前版本，此时保留本地编辑。

## 验证

首次运行先执行 `make setup`。Linux 需要 Chromium 运行库，Go 竞态检测需要启用 cgo 并安装 C 编译器。

| 命令 | 适用范围 |
| --- | --- |
| `make test` | 工程约束、Go 静态检查与测试、ESLint、TypeScript、Knip 和 Vitest |
| `make e2e` | 生成生产构建，在 127.0.0.1 的 18173、18174 端口运行全量 Chromium 测试 |
| `make ci` | 顺序执行上述两组检查，Go 测试启用竞态检测并禁用测试结果缓存 |
| `make release-check` | 完成 CI 后，复用同一份生产构建，在全新临时目录单独重跑发布演练 |

发布演练从空白稿开始，覆盖公式、粘贴来源、三档阅读与人工稿导出、跨级移动、归档、随记编辑、搜索、审批和深色主题。重启独立 Go 进程后，核对快照、页面资源和布局。检查只使用演示副本。三种宽度的恢复截图在 `bin/14-release/`，其他巡检图见[设计记录](docs/DESIGN.md)。分项命令和历史兼容性基线见 [CI 说明](docs/CI_GUARDRAILS.md)。

## 演示范围与人工复测

外部粘贴来源标记和润色差异用于阅读。服务端通过 `GET /api/events` 推送变更通知，浏览器自动更新目录和已保存的正文。遇到 412 时，未保存稿留在当前页面，刷新或关闭前应先导出。

自动化使用 Chromium 组合输入事件和触屏模拟。仍需在系统中文输入法下验证选词、回车和连续撤销，在实体手机上验证长按、选区拖动、软键盘弹出与底部安全区。Firefox 和 Safari 尚未复测。

[交接书](docs/brief.md) · [工程约束](AGENTS.md) · [设计记录](docs/DESIGN.md)
