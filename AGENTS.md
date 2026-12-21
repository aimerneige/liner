# Liner Agent 指南

本文件记录 Liner 项目的长期架构边界、产品决策、交互物理规范与开发约定，供所有 AI Agent 共同遵守与维护。

## 项目概览与架构边界

- **技术栈**：`server/`（Go 1.26 + Gin + GORM，SQLite 使用纯 Go `glebarez/sqlite`，**保持 CGO-free**）+ `web/`（Vite + React + TypeScript + Zustand + Three.js）。
- **独立账号体系**：Liner 维护自己的用户与角色系统（`admin` 可读写、`readonly` 只读且隐藏编辑入口），**绝不将 Liner 登录或权限绑定到 Navidrome 账号**。Navidrome 仅是管理员在设置页配置的后端服务；数据库内保存的配置优先于环境变量 / Compose 默认值。
- **音乐文件标签编辑**：位于 `/tags`（仅管理员可见），默认关闭，仅在配置 `LINER_MUSIC_DIR` 时启用。该功能会直接修改源音频文件，变更历史记录在 `<LINER_DATA_DIR>/tag-history`。

## 开发与测试约定

- **任务入口**：统一通过根目录 `justfile` 执行与维护任务（`just test`、`just build`、`just e2e [names]`、`just dev-server`、`just dev-web`），**不要新增或恢复 `Makefile`**。
- **前端类型检查**：必须使用 `npm run typecheck`（即 `tsc -b`，也是 `just test` 与 `npm run build` 所执行的），不要只跑 `tsc --noEmit -p .`（会漏检测试文件等项目引用）。
- **构建约束**：后端保持 `CGO_ENABLED=0`，不要引入需要 CGO 的依赖。

## 产品与元数据规则

- **联合艺人分割**：仅在 Navidrome 提供多艺人标签时自动拆分；无多艺人标签时保留原始整体展示，并提供手动拆分入口。**禁止**按 `,`、`/`、`×` 等分隔符做启发式猜测拆分。
- **Year 与 Release Date 分离**：`year` 表示首版发行年份，`release date` 表示当前收藏版本的发行日期（`YYYY`、`YYYY-MM` 或 `YYYY-MM-DD`）。两者分别编辑、排序并从 MusicBrainz 读取，**绝不合并，也绝不用 `release date` 覆盖 `year`**。卡片、书脊和自动生成内页均使用 `year`；`release date` 缺失时仅可在排序时回退到 `year`。
- **外部数据源边界**：
  - 发行元数据与实体扫图主来源为 **MusicBrainz + Cover Art Archive (CAA)**；其他来源评估见 `docs/artwork-sources.md` 与 `docs/fanart.md`。
  - **VGMdb**：仅通过 CDDB 网关按曲目时长查询多语言曲目标题，且必须满足：仅编辑者主动搜索时单张查询、遵守 `robots.txt` 限速并缓存、默认关闭（`LINER_VGMDB` / 设置页开启）。**禁止**抓取 VGMdb 网页、绕过 Cloudflare 或抓取图片，也不要在测试中对 VGMdb 发起批量查询。

## UI、包装与 3D 交互规范

- **UI 扁平化，实体才拟物**：界面控件（dock、抽屉、选择器、转场、图标等）保持扁平化——使用 `lucide-react` 或同风格单线图标与纯色填充，不加渐变、高光或重投影。3D 拟物效果仅用于实体对象本身（专辑盒、CD、黑胶、CD 机 / 黑胶唱机场景）。
- **纸套与开盖分两步**：专辑带外纸套（slipcase）时，取下纸套与打开盒盖是两个独立步骤——一次点击或「打开」只取下纸套，下一次才打开盒盖；合盖不会自动把纸套套回。唱片柜、360° 检视器和编辑页保持一致。
- **塑料盒歌词本定位**：歌词本可随机靠左、居中或靠右，同一专辑在各视图保持一致。前盖开口边内侧有两段随盖转动的透明挡条。歌词本的位置不影响光盘、卡扣和背卡图案的对齐。
- **塑料盒侧视比例**：前盖侧边与底部无纹理的光滑前沿等厚，默认书脊铺满余下的侧面。自动生成的书脊文字按实际印刷字号缩放，窄脊可缩小，厚盒不放大。保留手动纸宽和背卡裁切比例。
- **上下展开歌词本（booklet）物理模型**：Liner 中「歌词本」指 CD 实体 booklet（不是纯文本歌词文件）。对于上下展开（`bookletOpens = 'top'`），以平铺扫描为准：外侧上方为封面、下方为封底且均正立，内侧为歌词；折痕位于封面底部，阅读器中合拢态位于上半区、封面下翻展开；装入盒盖内时背面自动旋转 180°（支持手动旋转）。修改 booklet、裁切器或盒体渲染前须先核对平面展开几何关系（包装术语见 `docs/jewel-case-terminology.md`）。
- **自动生成封面 / 内页风格守则**：`web/src/packaging/styles.ts` 中的 `geometric` 样式保留克制的初版视觉（统一版式、小号衬线标题、细线几何纹样）；对 `geometric` 的优化仅限修复裁切、重叠、长文本、多曲目、纸盒比例等边界问题，不改变正常专辑的观感。需要新视觉风格时新增独立 style 注册，覆盖全部包装类型。

## 国际化（i18n）与错误处理

- 详细结构与维护步骤见 `web/src/i18n/README.md`，当前维护 **15 个 locale**（以 `zh-CN` 为基准源）。
- **UI 文案**：任何新增或修改的 UI 文案必须同步补齐全部 15 个 locale，并运行 `cd web && npm run typecheck && npm test`（`i18n.test.ts` 会校验 key 与占位符一致性）。
- **服务端错误**：面向用户展示的固定后端错误必须返回稳定的错误 `code`，由前端通过 `common.errors.<code>` 翻译，不要把未编码的硬编码文本直接暴露给用户。
- **歌词翻译语言列表**：AI 翻译目标、新增翻译、批量翻译及显示偏好中的语言选择器，必须严格复用 UI locale 列表（`web/src/lyrics/langs.ts` 中的 `TRANSLATION_LANGS`），不单独硬编码额外语言列表。

## 维护本文件

- 本文件是跨 Agent 共享的项目唯一规范入口，保持精炼、结构清晰、与当前代码事实一致。
- 当用户明确敲定新的长期产品决策、交互约束或架构边界，或纠正某项错误假设时，请主动更新本文件对应章节，并及时删除或修正已过时的规则。
- **仅记录仓库自身通用的约定**：不要将个人机器路径、SSH 主机名、账号凭证或单台设备的临时 workaround 写入本文件。
