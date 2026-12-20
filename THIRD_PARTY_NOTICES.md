# LearnOS 第三方软件与数据

第三方材料保留各自的版权和许可。完整的生产依赖版本见 package-lock.json。运行 npm ci 和 npm run build 后，dist/THIRD_PARTY_NOTICES.txt 包含下列说明、Apache-2.0 全文、日历来源许可，以及各生产依赖的版本和许可文本。发布 Web 构建时请保留该文件。「账户菜单 → 关于与源代码 → 第三方许可」可查看同一份内容。

- React、Express、jose、KaTeX、html-to-image 及 Markdown 处理链等使用 MIT 等许可证。KaTeX 的数学字体另按 SIL OFL 1.1 许可，字体署名、保留名称和条款见 LICENSES/KaTeX-fonts.txt。
- remark-math 和 rehype-katex 的包内 README 将许可指向共同的上游文本，副本见 LICENSES/remark-math.txt。来源 https://github.com/remarkjs/remark-math/blob/main/license
- Lucide React 的许可文件包含 ISC 条款和源自 Feather 图标的 MIT 声明，两部分均保留。来源 https://github.com/lucide-icons/lucide
- DM Sans 可变字体由 Fontsource 提供，保留 DM Sans Project Authors 的 SIL OFL 1.1 文本。来源 https://github.com/googlefonts/dm-fonts
- idb-keyval 的署名和许可声明随包提供，Apache-2.0 全文见 LICENSES/Apache-2.0.txt。
- 在线节假日来自 NateScarlet/holiday-cn，运行时获取，MIT 许可副本见 LICENSES/holiday-cn.txt。来源 https://github.com/NateScarlet/holiday-cn/blob/master/LICENSE 。内置离线日期另按国务院办公厅通知整理，原文链接见 server/holidayCalendar.js。
- Docker 基础系统和 Node.js 由上游镜像提供，其许可及声明随基础镜像保留。构建工具由开发环境安装。分发额外工具、基础镜像或自定义插件时，请分别核对其许可。
