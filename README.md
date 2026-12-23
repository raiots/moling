<img src="assets/icon.svg" width="64" height="64" alt="">

# Moling

个人知识库的本地演示。当前首页展示服务连接状态、空白稿和《机翼载荷反演笔记》。润色来自固定样例，无需模型密钥。编辑器和五种阅读模式将在后续阶段加入。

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

前者执行 Go 静态检查与集成测试、ESLint、TypeScript 和 Vitest。后者重新构建，在 `127.0.0.1:18173` 用独立临时数据运行 Chromium 测试，截图保存在 `web/test-results/`。Linux 需要具备 Chromium 运行库。

[交接书](docs/brief.md) · [工程约束](AGENTS.md) · [设计记录](docs/DESIGN.md)
