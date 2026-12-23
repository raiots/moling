# 随笔的阅读与书写界面

让读者先看到文章。首屏采用暖白背景、单栏无边框版心和系统中文字体。左上只放折叠目录与路径，右上保留保存状态、当前模式和更多操作。窄屏收起路径与次要操作。空库进入空白稿，样例从菜单打开。01 阶段暂用文稿列表核对连接，02 阶段替换为文章首屏。

## CSS 设计令牌

全局变量定义在 [global.css](../web/src/styles/global.css)，组件通过 CSS Modules 引用。字号、颜色、字重、间距和动效随主题与视口统一调整。

| 用途 | 变量 | 初始值 |
| --- | --- | --- |
| 纸面、正文、强调 | `--paper`、`--ink`、`--accent` | #FAF9F6、#292B28、#365F50 |
| 辅助文字、分隔线 | `--muted`、`--line` | #626760、#DEDFD8 |
| 正文与控件 | `--reading`、`--controls` | 系统宋体优先、系统黑体 |
| 正文、行高、段距 | `--body`、`--leading`、`--paragraph` | 18 px、1.85、0.85 em |
| 标题、字重、辅助文字 | `--title`、`--weight`、`--small` | 32 px，手机 26 px、600、14 px |
| 版心、侧边距、基础间距 | `--measure`、`--margin`、`--space` | 700 px、桌面 48 px 或手机 20 px、16 px |
| 过渡 | `--duration` | 150 ms，减少动效时为 0 |

深色跟随系统，正文对比度至少 4.5:1，键盘焦点清晰可见。工具条仅随选区出现，避开光标。对照组先原文后润色，用细竖线与小号 AI 标签标明来源。组间距大于组内距。聚焦从 3 px 虚化开始试验，允许改为淡化。

禁止仪表盘、统计卡片、常驻格式栏、源码分屏、代码行号、常驻对话框、嵌套圆角卡片和模板化 AI slop。避免大面积渐变、装饰阴影、无意义标签和占据首屏的宣传文案。

## 交接书第 6 节参考

仅阅读公开说明和许可，不安装全局插件，不执行外部脚本，不上传文稿或截图。

| 仓库及提交 | 范围 | 用途 |
| --- | --- | --- |
| tw93/Waza `59f3ee707a24` · MIT | [skills/ui](https://github.com/tw93/Waza/tree/59f3ee707a24/skills/ui)、[skills/check](https://github.com/tw93/Waza/tree/59f3ee707a24/skills/check) | 确定视觉方向，通过截图和代码差异复核 |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/ffe5389fa7e3) `ffe5389fa7e3` · Apache-2.0 | 排版与交互检查 | 按影响排序检查焦点、窄屏、空状态和反馈 |
| [anthropics/skills](https://github.com/anthropics/skills/tree/719bc4d77075/skills/frontend-design) `719bc4d77075` · Apache-2.0 | skills/frontend-design | 早期比较方向，保留一种风格 |
| [tw93/MiaoYan](https://github.com/tw93/MiaoYan/tree/e006d1439cae) `e006d1439cae` · MIT | 布局与键盘操作 | 折叠导航、单栏原位编辑 |

## 第 4 次提交的验收记录

使用同一篇《机翼载荷反演笔记》、相同视口与模式留存真实浏览器迭代前后截图。至少覆盖桌面写作、桌面对照和手机聚焦。按影响从高到低列出问题、复现条件、修改与复测结果，并检查 375、768、1440 px 下的长文滚动、溢出、深色、焦点和选区遮挡。
