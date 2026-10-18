# 方案：UX 审查整改（2026-10-18）

> 状态：**已批准执行**（2026-10-18 Andiii 批准「按计划一步步执行直到结束，遇到问题按推荐的做，完成后走正规 push」；D1-D5 均按推荐项：D1=A 诚实失败+重试 / D2=A 并集选项 / D3=用户明示修改完后统一 push（不在批1/2 后发版，留装机走查后定）/ D4=A 登记 SKILL §1 / D5=A 不过 spec 记 PROGRESS。P17 实测需装机环境，列为走查项第 0 条）。
> 2026-10-18 二轮修订：两份独立审读（代码事实 + 体验完整性）后原地修订——订正 isTaskRunning 桥面归属、asar 包数 18→19、exe mtime、aside 段数、计划文档 D7 行号、P3 钉子影响面、P19 根因表述、批4 与 ui-conventions/SKILL 钉子的冲突约束、D1 的 markFailed 前提、批2 缓存/electron 依赖等测试可行性缺口，并补总工期、P17 前提风险、六条原话销号清单、D3 交付 mechanics；逐条处置见各条目与 §4/§5.3。
> 触发：Andiii 2026-10-18 试用报障六条（侧栏不能拖宽/课名看不全/密度低；全屏学年学期选择像没更新；全屏点「提取视频」返回后落主页要重新找课；排队转写「好像是假的」；打包版转写必报「音频提取失败: Cannot find module 'ffprobe-static'」；「肯定还有很多问题没被发现，希望全面审视、全部找到、定位归因，给出完整 plan，审批通过后再动手」）。
> 取证方式：只读走读 + 实证命令（grep / sed / @electron/asar 读出厂 asar header / ls release 目录 / `npx vitest run` 全量）。**每条 finding 的 file:line 在本方案执笔时又逐条打开源文件复核过一遍**（31 条引用全部真实存在）；复核中发现并订正定位轮两处引用偏差，见 §2.0。
> 与既有方案的关系：`2026-10-07-semester-sync-with-platform.md`（已执行）批3 决定「CourseBrowser 学期 select 选项仍取本地 term 去重」（该计划 :87）——本方案 P6-P11 即该决策的遗留，批5 收口；`2026-09-13-sidebar-course-browser-ux.md` 的 304px 侧栏口径（P1-P5）与批C 的 sessionStorage 快照机制（P12-P17）分别是另两条历史线的延续。

---

## 0. 结论先说

31 条已定位问题，归 6 个问题域。其中 **3 条 high（P18、P22、P23）分属两个用户已经踩到的必炸级簇**，建议最先做、并可独立发版：

1. **打包版转写 100% 炸在抽音阶段**（P22-P24）：`extractAudio` 内部探时长时没透传 ffprobe 路径，回退 `require('ffprobe-static')`——该模块只在 devDependencies 且被 `build.files` 排除出 asar，打包后这个 require 必然 MODULE_NOT_FOUND。与用户报障原文逐字吻合。
2. **主进程重启后排队/在跑任务永久卡死**（P18-P20）：串行队列是进程内存态，启动时没有任何恢复 sweep；DB 行停在非终态、UI 照显「排队中」，自动推进永远不会发生——即用户说的「排队转写好像是假的」。且卡死行会让 renderer 的 `running` 永真，把 pending 行「启动」与 retryTask 挡死（P19，范围以这两条路径为界）。

其余按域：**侧栏宽度与密度**（P1-P5，304px 写死 + 无拖拽基础设施 + 下游两处公式把 304 当常量）；**全屏学期筛选**（P6-P11，平台学期目录只接进侧栏、全屏仍是本地去重）；**harvest 往返恢复**（P12-P17，快照只持久化「在哪」没有「在干什么」）；**其他 UX 收尾**（P27-P31，库迁移无确认、B 站导入冻结态、笔记内态不持久化等，均已有先例可抄）。

**总盘子**：7 批，规模预估相加约 **7.5-10.5 天**（批1 0.5-1 / 批2 1.5-2.5 / 批3 约 1 / 批4 1-1.5 / 批5 约 1 / 批6 1-1.5 / 批7 1.5-2；不含 P17 若失败的降级工程与各批真机走查，见下）。批1/批2 是两个必炸级（可独立发版，见 D3）；批3/批4 侧栏；批5 全屏学期；批6 harvest 恢复；批7 杂项收尾。每批一个 Conventional Commit、批批过四门禁（`npm run lint && npm run typecheck && npm test`，改桥面的批按 AGENTS.md 加跑 `npm run smoke`），测试数只增不减。

**一个必须摆到台面上的前提风险（P17）**：用户原话③有两个候选根因——快照缺「在干什么」维度（P12，批6 的修法只对此有效）与 sessionStorage 跨 file:// ↔ 校园域往返不存活（P17，本轮无法实测）。后者若为真，批6 整批降级为 §6 的范围外大改。**实测成本很低**（打包环境跑一次 harvest 往返、读 `seu-summary.ui-state.v1` 是否含往返前的 expanded/currentLesson 即可），建议**批准后先做这个验证、再排批6**。

**5 个决策项**（D1-D5，§4）需要 Andiii 拍板；其余按 AGENTS.md「纯实现细节选更简单方案」已直接定并写明理由。

---

## 1. 问题域与用户原话对照

| 域 | 用户原话（摘要） | 已定位问题 | 一句话根因 |
|---|---|---|---|
| A 侧栏宽度与密度 | ①「左侧课程树不能拖动调整宽度，课程名字看不全；左侧信息密度太低，希望优化升级」 | P1-P5 | 侧栏宽度是写死的 CSS 常量 304px，宽度维度从未引入（无拖拽 UI、无 state、无持久化），下游还有两处公式把 304 当常量；课程行固定构件多，名字被 ellipsis |
| B 全屏学期筛选 | ②「全屏展示课程界面时，学年学期选择好像没有更新，还是以前那个看不到所有学期、无法选择的版本」 | P6-P11 | 2026-10-07 上线的平台学期目录只接进侧栏「刷新学期」，全屏 CourseBrowser 的选项仍是本地已收录课程的 term 去重——没刷新过的学期在全屏不存在 |
| C harvest 往返恢复 | ③「全屏点『提取视频』回去之后默认回主页，要重新找一遍课程——用户去提取目录就是为了生成笔记，流程反人类」 | P12-P17 | 「返回」是主窗文档级往返（renderer 整页重载），sessionStorage 快照只存「用户在哪」（tab/展开/选中），没有「用户在干什么」（刚抓取的课）；且首跑 save effect 会在树到达前把展开态清空、恢复后无滚动定位 |
| D 排队转写 | ④「排队转写功能好像是个假的，无法使用」 | P18-P21 | 串行队列是进程内存态，启动时与 DB 非终态行没有同步点——重启后任务永久卡死；renderer 的 running 真值来自 DB 非终态行而非 main 队列，卡死行让 UI 自锁 |

**域 D 归因的前提申明（二轮修订补）**：会话内排队功能本身不假——`src/main/tasks/serial-queue.ts:20-24` 的 tail 链式推进保证前一个任务无论成败都会带出下一个（本轮读码确认）。因此「排队是假的」这一归因**只在用户重启过进程时成立**。而用户装的 v0.7.16 本身就带⑤的抽音必炸（P22），且自动更新「退出即装」（`autoInstallOnAppQuit=true`，`src/main/index.ts:227-238`）恰是 P18 列举的重启路径之一——④可能部分是「每个转写都炸」的感知后果，两条原话同源于一次更新重启完全可能。**执行批2 前先向 Andiii 确认一句**：是否重启过、任务是否全部失败、失败信息是不是「音频提取失败」。若用户实际从未重启，④ 的根因要转向抽音必炸（域 E）重查。
| E 打包二进制 | ⑤「音频提取失败: Cannot find module 'ffprobe-static' Require stack: .../app.asar/out/main/index.cjs」 | P22-P26 | ffmpeg.ts 自带一套 `requireBin`（直接 require npm 模块）绕过 binaries.ts 的 packaged-first 解析；这两个 static 包是 devDependencies-only 且被显式排除出 asar，打包后回退必炸 |
| F 全面审视新增 | ⑥「肯定还有很多问题没被发现或表述清楚，希望全面找到」 | P27-P31 | 资料库迁移无确认弹窗；B 站扫码等待期预览可改但被静默忽略；切 tab 后笔记五视图/任务筛选重置；二维码渲染失败死胡同；提示小字三四套并行定义（违反 SKILL §2） |

---

## 2. 问题清单

> 严重度：high = 用户已踩到的必炸/核心流程断裂；medium = 明确缺陷或结构性隐患；low = 打磨项/边缘路径。
> 复核状态：**[verified]** = 本轮打开源文件逐行核实；**[待人工确认]** = 引用已核实，但现象/取舍需真机或维护者确认。
> 每条只列位置、根因、证据、修复方向；实现细节（行数、命名）执行时定。

### 2.0 引用订正（执笔复核发现，2 处）

1. P2 定位轮证据里的 `CourseBrowser.tsx:1032-1046` **不存在**——该文件共 446 行。全屏网格实际在 `CourseBrowser.tsx:272`（`.course-browser-grid`）与 `:347`（`.course-card`）。本方案按真实行号引用。
2. P12 定位轮写的 `play-harvest.ts:308-335` 缺目录——实际路径 `src/main/school/play-harvest.ts:308-335`（`harvestPlayPage`，`restoreApp` 调用在 :330）。

### 2.1 域 A：侧栏宽度与密度（对应用户原话①）

#### P1 [verified] [medium] 侧栏宽度写死 304px，无任何拖拽入口

- **位置**：`src/renderer/style.css:525-527`（`.sidebar { width: 304px; flex-shrink: 0 }`）、`src/renderer/style.css:561`（`.sidebar.collapsed { width: 48px }`）、`src/renderer/App.tsx:98-104`（`PersistedUiState` 仅含 sidebarCollapsed，无宽度字段）、`src/renderer/App.tsx:459`（`<aside>` 内无分隔条子元素）。
- **根因**：侧栏自健康巡查批8（2026-09-12 遗留清单⑫）起只被设计成「展开 304 / 收起 48」二态——`App.tsx:203-205` 注释自述「a narrow window should not donate 304px permanently」——宽度维度从未引入：CSS 定宽 + `flex-shrink: 0`（父容器 `.app-main` 为 flex，`style.css:506`），无 resize UI、无 state、无持久化字段。
- **证据**：读上述行确认定宽与快照形状；跑 `grep -rn "resize|col-resize|row-resize|mousedown|pointermove|mousemove|drag" src/` 全库仅命中 window resize 监听（`App.tsx:251-252`、`use-qa-dock-at-hero.ts:54-57`）、click-outside mousedown（`LessonChip.tsx:54-61`、`NoteExportMenu.tsx:34-35`）与 textarea `resize: vertical`（`style.css:1836`）——无任何拖拽分隔条代码。
- **修复方向**（不实现，仅方向）：`.sidebar` 与 `.content` 之间加 4-6px 分隔条（`cursor: col-resize`，collapsed 态隐藏、收起时禁拖）；pointer 事件用 `clientX`（CSS px，window-zoom 缩放不引入物理/DIP 换算）；宽度写入单一 CSS 变量（默认 304，夹在 min≈240 与 max≈min(480, 视口比例) 之间——主窗 `minWidth: 960`，`src/main/index.ts:129`，窄窗下限要与之相容）；双击分隔条复位；宽度字段加进 `PersistedUiState`（sessionStorage，复用 `App.tsx:117-124` `savePersistedUi` 与 L206-210 既成机制，与 `sidebarCollapsed` 同生命周期语义）。

#### P2 [待人工确认] [medium] 课程名与副行被 ellipsis 截断（「课程名字看不全」）

- **位置**：`src/renderer/style.css:929-934`（`.course-name` nowrap+ellipsis）、`src/renderer/style.css:962-970`（`.course-sub` 同样）、`src/renderer/components/CourseTree.tsx:121-130`（行内构件）、`src/renderer/components/CourseTree.tsx:172`（副行单行）。
- **根因**：课程行头部要塞 caret(12px)+字徽(20px)+课程名+B站/同课徽标+计数药丸+最多 3 个 26px 常显动作键（`CourseTree.tsx:121-158`），固定构件把名字挤到 ellipsis；副行又是独立第二行单行 ellipsis，没有「名全显、副行让位」的优先级。**仓库自己承认过此妥协**：`CourseBrowser.tsx:59-63` 注释明写「the sidebar is 304px wide and truncates exactly the fields that tell 212 courses named «学位英语» apart」，`course-display.ts:24-26` 同述「teacher/room is the identity」——现行解法是躲进全屏 CourseBrowser(Ctrl+K)/MyStudyDialog(Ctrl+M)，侧栏本身未修。
- **证据**：读 `CourseTree.tsx:121-130`（head 行全部子元素）与 172（sub 单行）；读两处 ellipsis；全屏网格即为此存在的旁证（`CourseBrowser.tsx:272/347`）。「名字在实际 304px 下是否真被截」取决于具体课名长度，本轮未做真机度量，故整体标[待人工确认]（引用本身已核实）。**说明**：该「待人工确认」不质疑用户报障本身（原话已是存在性证据），确认的只是「被截的普遍程度与课名分布」这一度量细节——修复方向（拖拽 + 释放常驻构件）不依赖它。
- **修复方向**：拖拽宽度（P1）是治本项；辅以低成本缓解——**但「动作键改 hover 显现」必须走纯 CSS（opacity/visibility，DOM 不动）**：`tests/components/ui-conventions.test.tsx:64-69` 钉死 `.course-row-head .pin-btn` 数量为 3 且 aria-label 依次含 收藏/课程导图/删除课程（条件渲染会让 happy-dom 初渲染只剩 0 个按钮直接红），且 `docs/skills/ui-layout/SKILL.md:101-102` 要求课程三键「侧栏与全屏浏览页必须一致」而全屏侧（`CourseBrowser.tsx:358-374`）是常显的——DOM 结构动一侧就红一侧。副行与课程名改两段式或副行优先截断；`title` 全量已有（`CourseTree.tsx:121`、`190`）保留作悬停兜底。

#### P3 [verified] [medium] 侧栏宽度一动会静默破坏两处下游公式

- **位置**：`src/renderer/style.css:67-71`（`--content-max-wide: 1248px` = 视口 1600−侧栏 304−内边距 48，注释明写该算式）、`src/renderer/style.css:1767`（`.qa-dock` 宽公式硬编码 304px）、`tests/style-scale.test.ts:529`（钉住 1248px）、`tests/style-scale.test.ts:553-559`（钉住 qa-dock 公式结构）、`src/main/window-zoom.ts:37-48`（缩放公式）。
- **根因**：侧栏宽度从未参数化——`--content-max-wide` 的 1248 是 1600−304−48 的既算结果；`.qa-dock` 的宽 = 笔记右侧空白本身，公式 `calc(100vw - var(--space-5) - 304px - var(--space-5) - 640px - var(--space-3))` 直接内联 304。
- **证据**：读上述原文；本轮 grep `tests/style-scale.test.ts` 确认测试并未直接钉 `.sidebar` 的 304 字面（只钉上述两个下游不变量）。与 window-zoom 不冲突：zoom 作用于整个渲染层（`window-zoom.ts:45-48`，z=clamp(W/1600,1,2.5)），CSS px 下坐标与分隔条命中区等比放大，拖拽用 clientX 无需换算；SKILL.md §3「宽屏方向无断点、弹性函数优先」不排斥可变宽度（宽度变量随视口连续变化即弹性函数的自然形态），但 ≤1024 挂载时自动收起（`App.tsx:213-216`）须保持现状。
- **修复方向**：把 304/48 提为单一事实源变量（如 `--sidebar-width` / `--sidebar-width-collapsed`，由 App state 驱动），`.sidebar`、`--content-max-wide`、`.qa-dock` 公式三处同源引用。**钉子影响面（二轮修订订正）**：`tests/style-scale.test.ts:553-559` 只钉 `width: max(200px, min(460px`、`calc(100vw`、`640px`、`var(--space-3)` 四个片段、**不含 304px**（本轮重读确认）——把 `style.css:1767` 里的 304px 换成 `var(--sidebar-width)` 后这四条全绿；真正会红的只有 `:529`（`--content-max-wide: 1248px` 变成 calc 后）。因此规范变更面从「两个钉子」收窄为「一个钉子」：:529 改为等值 calc 表达式（钉住语义不变），:553-559 不动。按仓库纪律在 PROGRESS.md 记录理由；SKILL §1 宽度刻度登记见 **D4**。

#### P4 [verified] [low] 信息密度低是结构性的

- **位置**：`src/renderer/style.css:537`（.sidebar gap 12px）、`style.css:884`（.course-tree gap 8px）、`style.css:891`（course-item padding 3/5/7）、`style.css:944-958`（.pin-btn 26×26 常显）、`style.css:1134-1151`（.lesson-row 14px+徽标）、`src/renderer/App.tsx:459-654`（侧栏竖直堆叠）、`src/renderer/components/MyStudyPanel.tsx:84-99`（三组各自渲染完整特征 CourseTree）。
- **根因**：聚合区（我的学习）与目录区（全部课程）复用同一个全特征 CourseTree（`MyStudyPanel.tsx:106-135` 三组均走 renderTree→CourseTree），没有紧凑行变体；所有取值都在 SKILL §1 刻度内（不是 token 违规），密度成本来自「段数×每段行高×常驻控件」的乘积。
- **证据**：读 `App.tsx:459-654`——aside 顶层最多 7 个竖直段（head/search/term-row/meta/study-panel/all-courses/ManualAdd；search 与 term-row 为条件渲染，study-panel 与 all-courses 同在非搜索态三元分支里；二轮修订订正：此前误记 8 段）；读 `MyStudyPanel.tsx:106-135`；读行度量；对照 SKILL.md §1 刻度表确认取值合规。另注意 `tests/style-scale.test.ts:346/388` 两条侧栏 padding 存量（'0 2px' 侧栏头/树元信息、'8px' 折叠侧栏）在基线 allowlist 里（本轮已核对原文），重构时按「只减不增」纪律清理。
- **修复方向**：课程行做「紧凑变体」——**其中「动作键 hover 显现」同 P2 约束：必须纯 CSS（opacity/visibility，DOM 不动）**，否则红 `tests/components/ui-conventions.test.tsx:64-69`（3 键数量与 aria-label 顺序）与 `docs/skills/ui-layout/SKILL.md:101-102`（侧栏与全屏 `CourseBrowser.tsx:358-374` 常显三键必须一致）；副行仅展开时显示、lesson 徽标收 dot 或仅选中行显示；在「我的学习」组内与「全部课程」区分化密度；压缩侧栏头部区（搜索+学期行合并或学期行进 meta 行）。**验收量化（二轮修订补）**：执行批第一步用 `scripts/ui-probe.mjs` 实测现状基线行数，目标 = 基线 ×1.5 以上，且 >12 字符的课名在默认 304px 宽度不截断；改后再测一次，两个数字写进提交信息。不新增断点（SKILL §3 宽屏零 min-width 钉子）。

#### P5 [verified] [low] 仓库无既成拖拽分隔条模式可复用

- **位置**：`src/renderer/` 全库（无拖拽实现）；`src/main/window-zoom.ts:37-48`（唯一「尺寸随窗口变」机制，但属 main 侧窗口缩放，挂点见 `src/main/index.ts:157-170`）。
- **根因**：历史上所有「尺寸自适应」都走了另外两条路：窗口级缩放（main 侧 setZoomFactor）与连续弹性 CSS 函数（SKILL §3），renderer 内从未有过 pointer 拖拽先例。
- **证据**：本轮复跑 `grep -rn "resize|col-resize|row-resize|mousedown|pointermove|mousemove|drag" src/ --include=*.ts --include=*.tsx --include=*.css`，命中仅 P1 所列三类。
- **修复方向**：最小自绘实现（一个 <30 行的 pointer helper + SidebarResizer 组件，遵守 AGENTS.md 函数式/30 行/无 any 偏好）；交互增量（双击复位、方向键调宽、Reset 项）属可选，若只做基础拖拽+持久化，按 AGENTS.md「纯实现细节选更简单方案并在 PROGRESS.md 记录理由」处理即可。是否需要过 spec §9 见 **D5**。

### 2.2 域 B：全屏学期筛选（对应用户原话②）

#### P6 [verified] [medium] 全屏课程浏览器的学期选项仍只从本地已收录课程去重

- **位置**：`src/renderer/components/CourseBrowser.tsx:115-121`（terms useMemo 本地去重）、`CourseBrowser.tsx:202-218`（「按学期筛选」select 选项=terms）、`src/renderer/App.tsx:410-412`（挂载只传 `tree={state.tree}`）、`src/renderer/App.tsx:1091`（termOptions 状态）、`App.tsx:522`（platform 目录唯一消费点=侧栏「刷新学期」）。
- **根因**：2026-10-07 方案批3 明确决定「CourseBrowser 学期 select 选项值仍取本地 term 去重」（`docs/plans/2026-10-07-semester-sync-with-platform.md:87`），平台目录只落在侧栏刷新行；CourseBrowser 的 props（`CourseBrowser.tsx:14-32`）既没有 termOptions 也没有任何刷新能力。实测平台共 8 个学期、登录后只自动刷当前学期，其余学期的课不进本地库 → 在全屏选择器里根本不存在。
- **证据**：读上述行；`tests/components/course-browser.test.tsx:110-122` 现钉住本地去重值（'2025-2026'/'2026-2027'），需同步更新且测试只增不减；计划文档 §1 根因#2（:15）与批3（:87）；PROGRESS.md 批3 记账「CourseBrowser 筛选…统一走 termLabel」——只统一了标签、没换选项源。
- **修复方向**：`App.tsx:410` 挂载处新增 `termOptions={state.termOptions}`，CourseBrowser props 增加该字段；select 选项改为「平台目录 ∪ 本地去重 term」并集（存量 YYYY-YYYY 形态不在平台目录、需保留），展示统一走 `termLabel`；选中无本地课程的学期时给如实空态并引导刷新。桥面契约不变（`listTerms` 已存在）。

#### P7 [verified] [medium] 全屏内选不了、更刷不了其他学期——闭环断裂

- **位置**：`CourseBrowser.tsx:14-32`（props 无刷新/学期能力）、`CourseBrowser.tsx:167-174`（模态遮罩 role=presentation overlay）、`App.tsx:502-530`（侧栏选择器被遮罩挡住）。
- **根因**：批3 的交互设计把学期选择放在侧栏刷新区，全屏浏览器只承接本地筛选视图；CourseBrowser 是模态遮罩，侧栏在其下不可交互。
- **证据**：读 props 与挂载处（`App.tsx:410-429` 未传任何学期相关能力）；读 overlay 结构确认遮罩语义。
- **修复方向**：给 CourseBrowser 加一个「去刷新其他学期」动作（空态内链接或 select 旁按钮）：关闭浏览器并按需带上 acteId 触发 `state.chooseRefreshTerm` + `state.refreshTree`（两者已存在于 `App.tsx:1348-1358`/`1298-1336`，可直接复用）。最小方案：空态文案指路「关闭后请在左侧『刷新学期』选该学期并点刷新课程」。

#### P8 [verified] [low] 2026-10-07 计划的验收标准与修复范围不对称（文档/设计遗留）

- **位置**：`docs/plans/2026-10-07-semester-sync-with-platform.md:15`（§1 根因#2「学期选项是本地汇总」）、`:87`（批3 保留本地去重）、`:117`（验收标准#3）。
- **根因**：计划把「学期选项是本地汇总」列为根因之一，修复却只改了拉取侧（acteId）而保留浏览器选项为本地汇总；验收标准#3「课程浏览页按学期筛选出现第二学期且能过滤」只在用户已用侧栏刷新过该学期后才成立——未刷新过的学期在全屏依然选不到。
- **证据**：读计划文档三处原文；PROGRESS.md 批3 记账仅述「统一走 termLabel」。此为文档/设计层面的遗留分析，非代码缺陷本身。
- **修复方向**：二选一，属产品口径决策，见 **D2**：按验收#3 字面把平台目录并入浏览器选项（即 P6）；或在界面/spec 明示「浏览页筛选=本地已收录范围」的现状口径（当前只有计划文档提过，用户可见界面无任何说明）。

#### P9 [verified] [low] 两个 select 标签都含「学期」但语义相反

- **位置**：`src/renderer/App.tsx:508-528`（侧栏「刷新学期」=刷新范围）、`CourseBrowser.tsx:202-218`（全屏「按学期筛选」=视图过滤）。
- **根因**：2026-10-07 为最小改动把平台选择挂在侧栏刷新行，未给全屏筛选器做同源选项或语义标注；两处 aria-label 分别为「选择要刷新的学期」「按学期筛选」，均未说明数据范围差异。用户在官网养成「学期下拉=全部学期」心智（计划 §2 明言 termYear 就是网站学期下拉数据源），全屏里选不到全部学期会被读成「没更新」。
- **证据**：读两处 label/aria-label 原文。
- **修复方向**：低成本文案层——侧栏 select 加 `title`「选择下次«刷新课程»拉取哪个学期」；全屏 select 加 `title`「只筛选本地已收录的课（其他学期需先在侧栏刷新）」。或随 P6 的并集选项一并统一。

#### P10 [待人工确认] [low] 刷新过但 0 门课落库的学期，在全屏依旧不出现

- **位置**：`CourseBrowser.tsx:115-121`。
- **根因**：选项来源是本地去重集合本身，「刷新过但为空」与「从未刷新」在选项层面不可区分。
- **证据**：读该 useMemo（`set.add` 仅本地非空 term）；计划文档 :111（D7）、:115-119（§5 验收仅提 meta/toast 口径）。（二轮修订订正：D7 在 :111，此前误引 :107——那是 D3。）
- **修复方向**：若采纳 P6 并集选项，0 门学期随平台目录可见，空态如实说明即可顺带解决；否则维持现状并在空态补一句指引。

#### P11 [待人工确认] [low] 存量与新格式 term 在全屏筛选器并列

- **位置**：`src/shared/course-display.ts:66-69`（termLabel 对 YYYY-YYYY 原样返回）、`CourseBrowser.tsx:212-216`。
- **根因**：termLabel 只规范 `YYYY-YYYY-N`，存量值原样透传；计划 §6（:125）接受该迁移态但只考虑了数据兼容、未考虑全屏筛选器里的并列展示——同一学年会出现「2026-2027」（存量，实为上学期）与「2026-2027 第二学期」两个选项。
- **证据**：读 `course-display.ts:66-69` 正则 `/^(\d{4}-\d{4})-(\d+)$/` 与回退分支；读 `CourseBrowser.tsx:212-216` 直接渲染 `termLabel(t)`。
- **修复方向**：可选打磨——并集选项里对存量形态标注「（旧数据）」或按学年归组；最小方案是不动（文档已接受的迁移态），仅确保空态/说明文案不提「全部学期」字样以免误导。

### 2.3 域 C：harvest 往返恢复（对应用户原话③）

#### P12 [verified] [medium] 全屏点「抓取课时目录」往返后固定落主页，刚抓的课不可见

- **位置**：`src/renderer/App.tsx:1633-1641`（harvest 成功落地分支）；`App.tsx:98-104`（快照形状）；`App.tsx:217-221`（全屏浏览器瞬态）。
- **根因**：这条「导航」是主窗文档级往返（`app-context.ts:437-447` 导航到播放页，`nav-guard.ts:36-39` `loadMainRenderer` 整页重载 renderer），renderer 必然卸载重挂；唯一防御 sessionStorage 快照只持久化「用户在哪」（tab/expanded/currentLesson/allCoursesOpen/sidebarCollapsed），没有「用户在干什么」——刚抓取/正要处理的课程这一维不存在。用户抓目录前通常没有选中课时（正因找课才抓目录），`currentLesson=''` → 落地即 2026-09-05 UX 计划定义的干净主页。成功分支只 `setExpanded(add courseId)`：①「全部课程」默认折叠（`App.tsx:1110`），展开的课不在 DOM；②即使组开着，侧栏目录按 150 条分块（`App.tsx:1832-1835` + `628-631`），新课多在 catalog 深处不可见；③无任何滚动定位。登录流有「去选课」toast 动作先例（`App.tsx:1489-1495`），harvest 成功 toast 无动作（`App.tsx:1638`）。
- **证据**：读 `App.tsx:98-124/193/206/1103-1111/217-221/628-631/1489-1495/1526-1534/1615-1617/1621-1654/1832-1835`；`app-context.ts:366-372/423-448`；`src/main/school/play-harvest.ts:308-335`（finally 里 restoreApp，:330）；`src/main/ipc.ts:634-701`；`CourseBrowser.tsx:103-113/419-422`；`MyStudyDialog.tsx:47-52`；`tests/components/app-shell.test.tsx:202-219/549-576`。
- **修复方向**：照登录流先例补「落地编舞」——harvest 成功分支（已有 `outcome.courseId`，无需新 IPC）里 `setAllCoursesOpen(true)` + 树到位后把该课程行 `scrollIntoView`（存在性守卫，同 `NoteViewer.tsx:202-209` 先例），toast 加「去选课」动作；更一般地把「焦点课程」加进 `PersistedUiState`（进全屏浏览器/发起 harvest 时写、挂载时展开+开组+滚动），即批C 快照扩一维。**二轮修订补：`query` 一并纳入**——`PersistedUiState`（`App.tsx:98-104`）现无 query 字段，harvest 往返后侧栏搜索框清空；用户抓目录前往往正是搜到的那门课（「重新找一遍课程」的同源场景），恢复 focusedCourseId 时把当时的搜索词一并写回。**勿把 `courseBrowserOpen` 本身持久化**——2026-09-13 的决定（往返后落全屏浮层会盖住登录态）仍成立（`App.tsx:217-221` 注释自证）。

#### P13 [verified] [low] 挂载首跑必把 sessionStorage 里的 expanded 清成 []

- **位置**：`src/renderer/App.tsx:1615-1617`。
- **根因**：快照保存 effect 依赖 `[expanded, currentLesson, allCoursesOpen, tree]`，与拉树的挂载 effect（`App.tsx:1475-1610`，1518 `void applyLocalTree()`）同批次执行、树未到；`filter(id => tree.some(...))` 把全部展开 id 判为 stale 删掉。内存态不受影响（useState 初值已取快照，`App.tsx:1103-1104`），树到达后 effect 重跑自愈写回；但树到达前若再来一次文档级往返（二次 harvest/登录），展开态就真丢了。
- **证据**：`tests/components/app-shell.test.tsx:202-219` 只覆盖重挂载恢复，happy-dom 里树同步到达，测不到这个窗口。
- **修复方向**：树未加载（treeLoaded===false）时跳过 expanded 的 stale 过滤、只写不过滤的字段；或把过滤限定在「树本次确实变了且非空」的分支。

#### P14 [verified] [low] 往返恢复后没有任何机制把上下文滚进可视区

- **位置**：`src/renderer/App.tsx:358-361`（sidebar 唯一滚动是 onHome 回顶部）。
- **根因**：恢复逻辑只置状态不置视口；仓库里 scrollIntoView 先例都在正文区（`NoteViewer.tsx:202-209/554`、`MindMap.tsx:300`、`QaDock.tsx:63-66`），侧栏从未用过。
- **证据**：通读 `App.tsx` 两段，sidebarRef 仅在 358-361 与 459 出现；grep scrollIntoView/scrollTo 无侧栏命中。
- **修复方向**：树到位、选中行渲染后把 `.lesson-row.selected`（app-shell.test.tsx:217-218 即用该选择器）`scrollIntoView({ block:'nearest' })`；与「焦点课程滚动」共用同一 helper。

#### P15 [verified] [low] 恢复出的 currentLesson 不校验存在性——幽灵选中

- **位置**：`src/renderer/App.tsx:1526-1534`（恢复选中课时）；`src/main/ipc.ts:661-677`（harvest 删课时规则）。
- **根因**：挂载恢复只按 id 原样 `setCurrentLesson` 并触发加载，没有「树里没有这个 lesson 就清空」的校验；`loadNote` 对不存在的课时只清面板不清 selection（`use-notes-domain.tsx:239-249`），createAndRun 也没有存在性前置（`use-tasks-domain.ts:107-151` 只查绑定与在途）。若该课时在本次 harvest 中被判「平台已删且无产物」而删除，恢复后是幽灵选中：任务页挂着「创建并运行」，一点就主侧报错。
- **证据**：读上述行；ipc.ts:661-677 的 `DELETE ... id NOT IN keepIds`（protected 仅有产物行）。
- **修复方向**：树加载完成后若 currentLesson 不在任何课程的 lessons 里，走 `clearLesson()`（`App.tsx:1414-1419`）并可轻 toast 说明；createAndRun 加一道 tree 存在性前置，话术与主侧一致。

#### P16 [verified] [low] nav-guard 影响评估：修复不改导航目标，守卫无需改动

- **位置**：`src/main/nav-guard.ts:36-39/54-65/77-97`。
- **根因**：上述修复（快照加维 + 落地编舞 + 复用主侧 outcome 通道）都不改变导航目标；若想用 URL（hash/query）承载「焦点课程」会撞两层墙：守卫把页面发起的所有导航钉在 app+学校主机（批1 起 file:// 一律拒），且 `loadMainRenderer` 走程序化 loadFile 不触发 will-navigate，hash 本来活不过往返。
- **证据**：读 nav-guard.ts 全文三段（允许主机后缀、rendererIndexPath/loadMainRenderer、三个导航事件 + setWindowOpenHandler 全拒）。
- **修复方向**：保持现状，焦点课程放 sessionStorage 快照（同 UI_STATE_KEY），不引入 URL 状态；若未来真要 hash 路由，先补 will-navigate 对同文档 fragment 的放行并加钉住测试（fragment 是否触发 will-navigate 本轮未实测，标不确定——列入 §6 遗留）。

#### P17 [verified] [low] 「sessionStorage 快照跨 file:// ↔ cvs.seu.edu.cn 往返后是否完整保留」本轮无法实测

- **位置**：`src/renderer/App.tsx:89-94`（快照须在往返中存活的声明）；`tests/components/app-shell.test.tsx:202-219/549-576`。
- **根因**：现有测试用 happy-dom 同文档重挂载模拟 reload，跨域清空/存储分区差异测不到；仓库证据只有注释与 field case（2026-09-04「没有持久化就回到折叠树顶」→ 批C → 2026-09-05 sessionStorage），声称存活但本轮不可复现。**若实际被清，用户看到的就是完全默认态，与「默认回到主页」同样吻合——这是候选根因之二。**
- **证据**：`app-context.ts:350-364`（seedSessionStorage 只动校园源自己的 sessionStorage，不碰 app 的）；`app-shell.test.tsx:129-132`（beforeEach 显式 clear，测试完全掌控该存储）；本环境只读、未启动 Electron 打包应用，该检查记为**未跑**。
- **修复方向**：批6 验收时加真机/打包环境检查：harvest 往返后读 `seu-summary.ui-state.v1` 是否仍含往返前的 expanded/currentLesson；若不能活，把快照载体改为主侧（经 IPC 存 userData 或 harvestRuntime 顺带带回）——属范围外大改，见 §6。

### 2.4 域 D：排队转写（对应用户原话④）

#### P18 [verified] [high] 排队中/跑到一半的任务在主进程重启后永久卡死

- **位置**：`src/main/index.ts:197-240`（whenReady 启动序列：createContext→registerIpc→窗口绑定，无任何任务恢复 sweep）；`src/main/app-context.ts:196`（`queue: new SerialTaskQueue()`，纯内存）。
- **根因**：SerialTaskQueue 是进程内存状态，任务行是唯一持久化状态，但启动时二者没有同步点——链式推进只挂在运行中任务的成功回调上（`ipc.ts:1325` `chainNextBiliTask` 仅在 state==='succeeded' 时触发），重启后不触发；`cache-clean.ts:139-149` 的注释写着非终态行「随时可能被续跑」，是一句没有实现兑现的不实声明。重启路径含：正常退出重开、崩溃、自动更新退出即装（`index.ts:227-238` 注释 autoInstallOnAppQuit=true）。
- **证据**：读 `index.ts:197-240` 全序列；`app-context.ts:50-59,196`（内存单例）；`ipc.ts:1299-1346`（launchTask 仅被会话内事件驱动）；`App.tsx:1537-1553`（mount restore 只 setRunning(true)+setProgress 恢复显示，main 队列实际为空）。定位轮跑了 `npx vitest run`：1635/1635 过（146 文件，exit 0），无测试覆盖启动恢复（本轮未重跑，数字引自定位轮）。
- **修复方向**：启动时 sweep 非终态行，二选一（需产品裁决，见 **D1**）：① 诚实失败——启动即 markFailed(cancelled/interrupted)，UI 如实提供「重试」；② 自动恢复——mid-stage 行经 resumeDecisionFor 重新入队、pending 行按课程最旧一个自动启动（复用 bilibili chain 语义）。**①的「重试不丢进度」有一个必须写进实现的前提（二轮修订补）**：`resumeDecisionFor`（`src/main/ipc.ts:200-205`）只在 `row.state === 'failed' && row.failed_stage != null` 时才走 `resolveResumeStage` 降级——所以 sweep 必须用 `markFailed(id, row.state as Stage, ...)`（签名见 `src/main/tasks/queue.ts:48`）把**当前 stage 原样写进 failed_stage**，否则重试一律从 `fetching_course` 从头下载，「retry 不丢进度」不成立。降级后的逐 stage 复用口径（`src/main/tasks/resume.ts` 的 `degrade`，本轮读码确认）：从失败 stage 向下找第一个「输入就绪」的 stage 作恢复点——已下载的视频流完整（streamComplete）、已提取的音频文件在（existsSync）、B 站字幕快路径标记（skipped==='bilibili-subtitle'）均会复用；缺失或过期则降到生产它的 stage 重跑。①约 0.5 天（main ~40 行含 markFailed 传参 + 5 条钉住测试）；②约 1-1.5 天（需处理「用户本想放弃的行被自动续跑扣费」的边界 + 上限/去重复测）。

#### P19 [verified] [medium] 卡死态下 UI 自锁：排队行「启动」被禁用、retryTask 早退、满座挡新任务

- **位置**：`src/renderer/components/TaskPanel.tsx:403-412`（pending 行「启动」`disabled={running}`，title 谎称「队列忙碌，轮到它会自动开始」）；`src/renderer/hooks/use-tasks-domain.ts:153-156`（retryTask: if (running) return）；`use-tasks-domain.ts:126-129`（countActive()>=3 挡新提交）。
- **根因（二轮修订收窄表述）**：renderer 的 running 真值来源是 DB 非终态行（`isActiveState`，`use-tasks-domain.ts:15-17`；`App.tsx:1542-1552` mount restore 仅凭一行置 true），而非 main 实际队列。卡死行让 running 永真后，**被挡死的是两条路径**：pending 行「启动」按钮 disabled（`TaskPanel.tsx:403-412`，title 还谎称「队列忙碌，轮到它会自动开始」）与 `retryTask` 的 running 早退（`use-tasks-domain.ts:153-156`）。需要说明的是 `createAndRun` 在 running=true 时走的是 queued 分支、**并不早退**（`use-tasks-domain.ts:124-142`），main 队列实际为空、`tasks:runAsync` 的前置校验（同课在途/满座/重复入队，`ipc.ts:1376-1384`）都过得去——用户仍可创建新任务并正常跑完；且「先把行取消成 failed 再重试」本身就是一种自救（只是每行都要多点两步、且提示文案是错的）。结论仍成立（UI 自锁 + 误导性话术），但范围以上述两条路径为界。
- **证据**：读上述原文；`tests/components/task-panel.test.tsx:44-54` 只钉了 running=false 的非重启态（那时启动可点），重启态无测试。
- **修复方向（二轮修订订正桥面归属）**：两个选项。(a) **pending 行的「启动/重试」放行**（推荐，不动桥面）：main 的 runAsync 本就有前置校验，重复入队会被 `ipc.ts:1384` 与 SerialTaskQueue.enqueue 拒掉；renderer 小改 + 2-3 条测试，约 2-4 小时。(b) 把 running 初值改问 main——**注意：`isTaskRunning` 并不在渲染层桥面上**：它只是 `registerIpc` 返回给 index.ts 的主进程 IpcHandle 成员（`src/main/ipc.ts:281` 声明、`:2175` 实现），`src/shared/bridge.ts` 无 `tasks.isTaskRunning`、`scripts/smoke-cdp.mjs:124` 的 tasks 组是 `['create','list','runAsync','cancel','remove','clearFinished','onProgress']`、preload 零命中（本轮 grep 实测）。选 (b) = **新增**桥面方法 + IPC 通道，随之必须同步 `tests/fake-bridge-contract.test.ts` 与 smoke-cdp.mjs 的 EXPECTED_BRIDGE 并跑 `npm run smoke`（AGENTS.md 纪律）——成本与风险都按「新增方法」计，不是「扩展返回结构」。

#### P20 [verified] [medium] renderer 与 main 对「在跑/排队」各用一个口径，重启后必然漂移

- **位置**：`src/renderer/hooks/use-tasks-domain.ts:103-105`（countActive 数 DB 行）vs `src/main/ipc.ts:1376`（activeCount = queue.members().length）；文案 `use-tasks-domain.ts:127` 与 `ipc.ts:1383`「已有 3 个任务在排队/运行，等一个完成再排吧」。
- **根因**：状态双源且无同步点：DB 行是持久真相、内存队列是执行真相，P18 的启动不同步让二者在重启后必然漂移——提示话术对空队列说满座，「排队下一节」的 queued 判定也建立在漂移口径上。
- **证据**：读两处原文对照；全量测试绿但无跨进程一致性测试。
- **修复方向**：单一事实源——提交前经一次轻量 IPC 问 main 队列深度（注意：这需要**新增**一个桥面方法，`isTaskRunning` 只是主进程 IpcHandle 成员、不在渲染层桥面上，见 P19；若不想动桥面，也可让 main 在现有 `tasks:runAsync` 的拒绝话术里带上真实队列深度，renderer 原样展示）；P18 修复后两者自然一致，此项可作其收口项。约半天。

#### P21 [verified] [low] 'pending' 一个状态混用两种语义，「取消排队」在真实排队态几乎不可达

- **位置**：`src/renderer/hooks/use-tasks-domain.ts:89-92`（launch(!queued) 先 setProgress state:'pending'）；`src/renderer/components/TaskPanel.tsx:267,273,305-309`（queued 卡分支）。
- **根因**：launch 对首任务用 state:'pending' 表达「刚创建未开跑」，与「排在队列里等」共用一态；TaskStatusCard 的 queued 分支只认 `progress.state==='pending'`，而排队任务按设计不进展卡（`use-tasks-domain.ts:87-89` 注释）——首个任务的卡会瞬显「排队中（等待当前任务完成）」+「取消排队」，真正排队中的第二个任务反而没有进度卡。
- **证据**：读上述原文；`tests/components/task-panel.test.tsx:78-91` 钉的「取消排队」需手动传 state:'pending' 的 progress 才复现，真实流水中不可达（本轮已核对）。
- **修复方向**（按 AGENTS.md 直接定，不抛回）：首任务改用 'starting' 语义（或等首个 stage 事件再亮卡，排队任务的可见性由 history 行的「取消」承担）——取后者更简单，不新增状态值；「取消排队」从 TaskStatusCard 挪到 pending 行或删除该罕解分支。1-2 小时，含一条测试订正（订正理由写 PROGRESS）。

### 2.5 域 E：打包二进制（对应用户原话⑤）

#### P22 [verified] [high] 打包版每次跑到抽音阶段必炸：extractAudio 内部探针漏传 ffprobe 路径

- **位置**：`src/main/media/ffmpeg.ts:122`（`const duration = await probeDuration(audioPath)` 不带 ffprobe 参数）、`ffmpeg.ts:261-264`（probeDuration 转调 probeMedia(file) 也不带）、`ffmpeg.ts:240-241`（`run(ffprobe ?? requireBin('ffprobe'), …)` 回退）、`ffmpeg.ts:294-300`（requireBin 直接 `require('ffprobe-static')`，299 行）；错误包裹点 `src/main/tasks/orchestrator.ts:568-570`。
- **根因**：`extractAudio`（`ffmpeg.ts:99-124`）第 122 行调 probeDuration 时不带 ffprobe 路径 → probeMedia 走 `ffprobe ?? requireBin('ffprobe')` 回退 → requireBin 直接 require npm 模块。而 ffprobe-static 只存在于 devDependencies（`package.json:116`）、dependencies 没有它（`package.json:129-133`）、`build.files` 又显式把它排除出 asar（`package.json:34-35`）——打包后这个 require 必然失败。ffmpeg 不炸是真实的：所有 ffmpeg 调用点都注入了 `deps.ffmpeg`（orchestrator.ts:438/554/563/632/704/735、fetchStreamDefault 467/513），`ctx.ffmpegPath()` 在打包机里解析到 extraResources 落盘的 exe（`ipc.ts:326-327`）；唯一漏透传路径的恰恰是 ffprobe 的内部探针。dev 不炸：dev 下 packagedBinary 返回 null，回退 require 能从 node_modules 解析到（devDependency 已安装）。
- **证据**（定位轮实证命令及结果，本轮复核引用与源码行；二轮修订订正两处数字）：`grep -n 'require("ffmpeg-static")\|require("ffprobe-static")' out/main/index.cjs` → 4 处运行时 require；`grep -ao 'require("ffprobe-static")' release/win-unpacked/resources/app.asar` → 命中；用 @electron/asar `listPackage` 读该 asar → node_modules 顶层 **19 个包**（argparse、better-sqlite3、builder-util-runtime、debug、electron-updater、fs-extra、graceful-fs、jpeg-js、js-yaml、jsonfile、lazy-val、lodash.escaperegexp、lodash.isequal、ms、node-addon-api、sax、semver、tiny-typed-emitter、universalify），ffmpeg-static/ffprobe-static 均不在 asar 内（本轮复跑该命令复现 19，此前「18 项」为误数）；`ls -l release/win-unpacked/resources/ffmpeg/` → 目录 mtime Oct 10 23:16，ffmpeg.exe(82MB) 与 ffprobe.exe(63MB) 两个文件 mtime 均为 **Sep 20 09:58**（来自 npm 包本身，非构建产物——此前「Oct 10 构建」表述不严），说明 packagedBinary 两个都能解析成功、生产路径唯一炸点就是 `ffmpeg.ts:299`。错误文案与用户原话逐字吻合。
- **修复方向**：按用户给定方向落地——运行时只认 extraResources 落盘的二进制。最小修法：`extractAudio` 第 122 行改 `probeDuration(audioPath, ffprobePath())`，probeDuration 增加 ffprobe 形参转交 probeMedia；更彻底：删除 `ffmpeg.ts:294-300` 的 requireBin，让 probeMedia/hasAudioStream/extractAudio/extractKeyframes 的可选参数默认值直接取 binaries.ts 的 `ffmpegPath()/ffprobePath()`（packaged-first 解析），从调用形状上杜绝漏传。

#### P23 [verified] [high] requireBin 是完全绕过 binaries.ts 的第二套二进制解析机制

- **位置**：`src/main/media/ffmpeg.ts:294-300`（与 `src/main/media/binaries.ts:17-45` 形成两套并行解析）。
- **根因**：binaries.ts:17-27 packagedBinary 已实现正确的打包优先解析（process.resourcesPath/ffmpeg/*.exe），但 ffmpeg.ts 没有复用它，而是自带 requireBin 直接 require npm 模块；两个模块都是 devDependencies-only 且被 build.files 排除出 asar，这套回退在打包后 100% 不可用——任何未来忘记注入路径的新调用点都会复现本次事故。
- **证据**：out/main/index.cjs 中 4 处运行时 require 的位置：18516（binaries.ts:33）、18523（binaries.ts:42）、21604（ffmpeg.ts:297）、21605（ffmpeg.ts:299）——定位轮 grep 实测；出厂 asar 中同样存在这些 require。
- **修复方向**：删除 requireBin，ffmpeg.ts 改为 `import { ffmpegPath, ffprobePath } from './binaries'` 作为唯一解析入口（单一事实源）；binaries.ts 已具备 resourcesPath 优先逻辑，无需新增机制。

#### P24 [verified] [medium] binaries.ts 的 npm 回退把「打包缺失」伪装成「模块缺失」

- **位置**：`src/main/media/binaries.ts:29-45`（require 回退在 33 与 42 行）。
- **根因**：回退依赖的 ffmpeg-static/ffprobe-static 只在 devDependencies、不在 dependencies，且 build.files 显式排除出 asar；生产 `npm install --omit=dev` 场景下模块根本不存在，回退分支是死路，只会把「打包缺失」伪装成「模块缺失」——这正是本次问题难以自诊断的原因（用户看到的是 Cannot find module，而非「二进制没打进安装包」）。binaries.ts:35/44 抛的 'ffmpeg/ffprobe binary not found (…-static not installed?)' 消息本身也已被打包现实证伪。
- **证据**：读 package.json:34-35 与 129-133；出厂 asar 实测 node_modules 顶层 19 个包、不含这两个包（本轮复跑 listPackage 复现，见 P22）。
- **修复方向（二轮修订补可行性约束）**：首选——去掉 33/42 两处 require 回退，resources 二进制缺失时直接抛带期望路径（`<resources>/ffmpeg/ffprobe.exe`）的错误，**不做 dev 兜底**（dev 下没有 extraResources 布局、打包形态无从测试，兜底分支反而是本次事故的同款温床）。若确需 dev 兜底：**不得直接 `import { app } from 'electron'`**——binaries.ts 现为零 electron 依赖（仅 import fs/path/crypto，`binaries.ts:9-11`），而直接依赖 binaries.ts/ffmpeg.ts 的 8 个测试文件（media-ffmpeg、media-guards-u4、media-thumb-fidelity、orchestrator、orchestrator-bili-direct-frames、orchestrator-ppt-thumbs、pipeline-e2e、task-pipeline-u4）无一 mock electron（本轮 grep `vi.mock('electron')` 零命中；对照 `tests/ipc.test.ts:28-33` 是显式 vi.hoisted + stubElectron 才敢 import electron 的模块）——vitest node 环境下 import electron 得 undefined，`app.isPackaged` 会抛。稳妥做法是**注入 `isPackaged` 形参或读 process.env 判据**（如 `SEU_PACKAGED=1` 由构建/测试设置），保持 binaries.ts 可零桩测试。

#### P25 [待人工确认] [medium] 测试与门禁双重缝隙：四绿拦不住这个必炸 bug

- **位置**：`tests/orchestrator.test.ts:68-73`、`tests/orchestrator-bili-direct-frames.test.ts:60-61`（本轮核对：这两处确实直接 require 两个 static 包）；`tests/media-ffmpeg.test.ts:8`、`tests/pipeline-e2e.test.ts:9`（本轮核对：这两处实为 `import { ffmpegPath, ffprobePath } from '../src/main/media/binaries'` 经注入——定位轮把四处并称「直接 require」，其中这两处表述不准，但「都不模拟 packaged 布局」的结论不变）；`scripts/verify-asar.mjs:1-13`（门禁范围仅 out/ 磁盘树与 asar 内文件 sha256 一致性）。
- **根因**：测试环境（vitest，dev 语义）里 require('ffprobe-static') 本来就能解析，测试结构上依赖这两个包的 dev 时装在；verify-asar.mjs 不断言 bundle 不含对 devDependency 的运行时 require，缺一道「打包卫生」闸门——所以 lint/typecheck/test/smoke 四绿拦不住，v0.7.16 带病出厂。
- **证据**：本轮跑 `grep -rln 'resourcesPath\|packagedBinary' tests/ scripts/` → **exit 1，零命中**（无任何测试 stub 过 packaged 布局）；verify-asar.mjs 头注释自述 scope 仅 out/ 树一致性；而出厂 asar 实测含 require("ffprobe-static") 且不含该模块（node_modules 顶层 19 包，见 P22）——这类矛盾现有门禁发现不了。
- **修复方向**（不实现）：(a) 构建/发布门断言 `out/main/index.cjs` 与 app.asar 中零出现 `require("ffmpeg-static")`/`require("ffprobe-static")`（字符串可 grep，挂 verify-asar 之后或独立 vitest 用例）；(b) 为 binaries.ts 补单测——**先加一个缓存重置缝**：`cachedFfmpeg`/`cachedFfprobe` 是模块私有 `let`（`binaries.ts:47-48`）、无重置导出，同一 worker 内只要先前有测试（media-ffmpeg.test.ts、pipeline-e2e.test.ts 都会调 `ffmpegPath()`/`ffprobePath()`）先解析过，后跑的 packaged 布局用例拿到的就是缓存值、两种布局断言互相污染——需导出 `__resetBinaryCacheForTests()` 或在用例里 `vi.resetModules()`；然后 stub `process.resourcesPath` 指向临时目录，分别造「有/无 ffmpeg/ffprobe.exe」两种布局，断言解析走 resources 优先、缺失时报清晰错误（stub 方式同 (b) 的注入约束，不 import electron）。

#### P26 [verified] [low] binaries.ts 注释与 Electron 运行时事实不符

- **位置**：`src/main/media/binaries.ts:19-20`。
- **根因**：注释「process.resourcesPath exists only inside a packaged Electron app」与事实不符——dev 下该变量同样存在（指向 electron 发行版 resources 目录），dev 行为实际依赖 existsSync 失败回退而非变量不存在。逻辑本身无害，但错误注释会误导后续维护者理解 dev/packaged 分支差异。
- **证据**：本轮走读 binaries.ts:17-27：代码只判 `resourcesDir == null` 后 join+'ffmpeg' 存在性；dev 下 resourcesPath 非 null 但无 ffmpeg/ 子目录故返回 null——与注释表述的「仅打包后存在」不是同一机制。
- **修复方向**：修注释为「exists only … 下指向 electron dist resources，ffmpeg/ 子目录仅 extraResources 打包后存在」；属文档订正，无行为变更。

### 2.6 域 F：全面审视新增（对应用户原话⑥）

#### P27 [verified] [medium] 资料库「浏览…」选中即整库迁移，无确认弹窗

- **位置**：`src/renderer/components/SettingsPanel.tsx:223-227`；`src/renderer/hooks/use-config-domain.ts:293-314`；`src/main/ipc.ts:1028-1059`。
- **根因**：「浏览…」标签与任务缓存行的无害「浏览…」同名，掩盖了「迁移整库 + 需重启」的重量；迁移路径绕开了确认闸门——renderer chooseLibrary 直接发 IPC，main `settings:chooseLibrary` 仅守「有任务在跑则拒绝」（`ipc.ts:1036-1039`，且该守卫连崩溃残留的非终态行也算），选完目录即 migrateLibrary。而退出登录/删除 Provider/清空任务都有 Dialog 确认。
- **证据**：读上述三处；对照 `SettingsPanel.tsx:330-341`（退出登录 Dialog）、`ProviderPanel.tsx:371-382`（删除 Dialog）、`TaskPanel.tsx:350-361`（清空 Dialog）均有确认（本轮已核对）。
- **修复方向**（按 AGENTS.md 直接定）：给迁移补一个共享 `ui/Dialog` 确认（说明将移动全部数据、需重启、旧库保留作兜底、暂无还原入口）；按钮标签从「浏览…」改为「迁移到…」以匹配动作重量，与缓存行的无害「浏览…」消歧。

#### P28 [verified] [medium] B 站扫码等待期预览可改但被静默忽略——「看着选了A、实际导了B」

- **位置**：`src/renderer/components/BiliImportDialog.tsx:253`（`pendingPages.current = preview.selected` 点击时冻结一次）、`186-192`（confirmed 时 doImport 用冻结的 pending）、`313-328`（分P chip 持续渲染可点）、`365`（仅禁用主导入按钮，不禁用 chip）。
- **根因**：登录相位 `loginPhase==='qr'` 下预览/分P 选择区未禁用也未隐藏；「待导入集合 pendingPages.current」与「可见选择态 preview.selected」两份真相分离，晚到的编辑不进 pending。
- **证据**：读上述行。
- **修复方向**（按 AGENTS.md 直接定，取更简单方案）：扫码等待期间禁用（而非隐藏——保持布局稳定）分P 选择区与全选/清空；或让 pendingPages 在确认那一刻读取 preview.selected（与界面显示同一真相）。取前者，改动面更小。

#### P29 [verified] [low] 切 tab 或平台往返返回后，笔记五视图/体检面板/任务筛选全部重置

- **位置**：`src/renderer/components/NoteViewer.tsx:179`（view）、`187`（healthOpen）、`189`（fullMapOpen）、`245`（tocActive）均为本地 state；`src/renderer/App.tsx:730`/`688`（tab 条件渲染即卸载）；`src/renderer/components/TaskPanel.tsx:328`（filter 为 HistoryList 本地 state）。
- **根因**：这些态是组件本地 useState，而二者随 tab 切换被卸载重挂；「入口跳转返回」的上下文恢复（PersistedUiState）只覆盖了 tab/课时/侧栏/展开，未覆盖笔记内阅读态与任务筛选。
- **证据**：读上述行。
- **修复方向**（按 AGENTS.md 直接定，取最小范围）：把当前 `view` 提升到 notes 域或纳入 PersistedUiState，任务筛选提升到 TaskPanel/域级，使切 tab 与平台往返后恢复；滚动位置以 note-id+view 为键记 scrollTop 到 sessionStorage 属可选增量，本轮不做（原因：写入频率高、收益低，记 PROGRESS）。

#### P30 [verified] [low] 二维码渲染失败是死胡同：无码可扫、无重试入口

- **位置**：`src/renderer/components/BiliImportDialog.tsx:227-232`（catch 只改状态行文案）、`377`（`{qrImage != null && <img .../>}` 失败时无图）。
- **根因**：渲染失败分支只更新提示文案、未提供任何可扫描的替代物（无二维码图、无 qrUrl 文本、无「重新获取」按钮），轮询却继续；重新取码只能靠关窗重开（open 复位会清掉已选分P）。
- **证据**：读上述行——`res.value.qrUrl` 仅用于生成 dataURL、从不渲染为文本。
- **修复方向**（按 AGENTS.md 直接定）：渲染失败时给出 qrUrl 文本/可复制链接 + 一个「重新获取二维码」按钮（重取即重新走取码流程）；触发条件罕见，严重度低。

#### P31 [verified] [low] 提示小字三四套并行定义，违反 SKILL §2「同一视觉角色只允许一处定义」

- **位置**：`src/renderer/style.css:621`（.study-hint, font-size-xs）、`style.css:1922`（.settings-hint, sm）、`style.css:2070`（.msg, sm）、`style.css:1375`（.about-note）；`src/renderer/components/MyStudyPanel.tsx:72/116/124`（分组空态用 study-hint；二轮修订订正：`<p class="study-hint">` 在 :72，:71 是三元分支行）；`docs/skills/ui-layout/SKILL.md` §2。
- **根因**：提示/空态小字逐处新建 class、未收敛到 `.msg` 单一角色；SKILL 的两种空态纪律不在 `tests/style-scale.test.ts` 钉子范围内（该钉子只强制 gap/line-height/letter-spacing token 与 padding allowlist），所以漂移不会被门禁拦住。
- **证据**：本轮核对四处 class 定义原文与 MyStudyPanel 用法；SKILL.md §2「空态只有两种形态…同一视觉角色只允许一处定义」。边界存疑：study-hint/settings-hint 也可辩称是「提示」而非「空态」；且未按 SKILL §7 做截图实测量测，仅做了 CSS 结构层比对，故标低严重度。
- **修复方向**：把分组空态/设置提示统一收敛到 `.msg`（或为「提示小字」定一个基原），删除 `.study-hint`/`.settings-hint` 的独立定义；属 SKILL §2 收敛，改前按 SKILL §7 实拍对照。

---

## 3. 分批实施计划

排序原则：两个用户已踩到的必炸级（批1/批2）优先且可独立发版；侧栏两批（批3→批4）有硬依赖（宽度单一事实源是先决条件）；批5/批6/批7 相互独立，按「用户原话顺序 + 与侧栏批的文件冲突最小化」排列。每批一个 Conventional Commit、批批过四门禁。

### 批1 — 打包二进制：运行时只认 extraResources 落盘二进制（优先级 0，域 E）

- **目标**：打包版抽音阶段不再炸；二进制解析收敛为单一事实源；补两道打包卫生闸门。
- **涉及文件**：`src/main/media/ffmpeg.ts`（探针路径透传 / 删 requireBin）、`src/main/media/binaries.ts`（去 npm require 回退、修注释 P26、**加缓存重置缝供测试使用**——模块级 `cachedFfmpeg/cachedFfprobe`（`binaries.ts:47-48`）无重置导出，不补缝则 P25(b) 的两种布局用例互相污染）、`tests/media-ffmpeg.test.ts` 或新 `tests/media-binaries.test.ts`（packaged 布局单测：stub resourcesPath 或注入 isPackaged 形参，**不 import electron**——8 个直接依赖方无一 mock electron，见 P24）、`scripts/verify-asar.mjs` 或新 vitest 用例（bundle 零 require 闸门）。
- **验证方式**：四门禁（`npm run lint && npm run typecheck && npm test`）；新增两道闸门测试；**真机走查项（纳入 §5.3 销号清单）**：`npm run dist` 后 grep 出厂 asar 与 out/main/index.cjs 无两个 require、跑一个真实课时全程过抽音阶段。本轮为只读方案件，未跑任何门禁。
- **规模预估**：main ~40 行 + 2 道闸门测试 + 1 条注释订正 + 缓存重置缝；约 0.5-1 天。

### 批2 — 任务队列：启动恢复 sweep + UI 解锁 + 口径统一（优先级 0，域 D）

- **目标**：重启后排队/在跑任务不再永久卡死；卡死态下用户可自救；renderer 与 main 口径一致。**策略按 D1 裁决执行**；执行前先向 Andiii 确认④的归因前提（是否重启过、任务是否全部失败，见 §1 域 D 申明）。
- **涉及文件**：`src/main/index.ts:197-240`（whenReady 加 sweep，或抽 `src/main/tasks/resume-sweep.ts`）、`src/main/ipc.ts`（markFailed 传 stage、重入队；**若选 P19(b) 问 main 方案则此处是新增 IPC 通道 + 桥面方法，不是扩展返回结构**）、`src/main/tasks/cache-clean.ts:139-149`（注释与实现对齐）、`src/renderer/App.tsx:1542-1552`（running 初值口径）、`src/renderer/hooks/use-tasks-domain.ts`（retryTask/launch 口径、P21 语义）、`src/renderer/components/TaskPanel.tsx`（pending 行放行 + queued 卡分支）、`tests/`（启动 sweep 钉住测试——含 markFailed 把当前 stage 写进 failed_stage 的断言、task-panel 重启态测试、P20 一致性测试）。
- **验证方式**：四门禁 + 新增测试（fake db 造非终态行 → 启动 sweep 行为钉住；重启态 pending 行可点）；**默认不走 P19(b)**（不动桥面、无需 smoke）；若 Andiii 或执行时改选 (b)，则必须同步 `src/shared/bridge.ts`、`preload`、`tests/fake-bridge-contract.test.ts`、`scripts/smoke-cdp.mjs` 的 EXPECTED_BRIDGE 并跑 `npm run smoke`（AGENTS.md 钉死纪律）。
- **规模预估**：D1 选①约 0.5 天（含 markFailed 前提）+ P19/P20/P21 约 1 天；选②约 1-1.5 天 + 1 天。合计 1.5-2.5 天。

### 批3 — 侧栏宽度参数化与拖拽分隔条（优先级 1，域 A 基础设施）

- **目标**：侧栏宽度可拖拽调整并持久化；304 收敛为单一事实源变量，两处下游公式同源引用。
- **涉及文件**：`src/renderer/style.css`（`.sidebar` 改 `width: var(--sidebar-width)`、`--content-max-wide` 改引用、`.qa-dock` 公式改引用、新增 `.sidebar-resizer` 样式）、`src/renderer/App.tsx`（宽度 state + PersistedUiState 加字段 + savePersistedUi 复用 + 挂 SidebarResizer）、新增 `src/renderer/components/SidebarResizer.tsx`（或 hooks/use-column-resize.ts，<30 行 pointer helper）、`tests/style-scale.test.ts:529`（**唯一需要动的钉子**：`--content-max-wide: 1248px` 改为等值 calc 表达式，钉住语义不变；:553-559 只钉四片段不含 304px、换成 var 后全绿，不动——属规范变更，PROGRESS.md 记录理由）、`tests/components/app-shell.test.tsx`（宽度持久化往返恢复）。
- **验证方式**：四门禁 + `node scripts/ui-probe.mjs` / `scripts/ui-shots.mjs` 实拍（拖宽后内容轴与追问坞「任何窗宽零重叠」保持；窄窗 ≤1024 自动收起现状不变）；D4 若裁「登记刻度」则同步 SKILL.md §1。
- **规模预估**：约 1 天（含钉子更新与实拍）。
- **注意**：本批是批4 的硬前置（紧凑变体的密度断点与宽度联动）；`min≈240`/`max≈min(480, 视口比例)` 与主窗 `minWidth: 960`（`src/main/index.ts:129`）相容。

### 批4 — 侧栏密度与课程名可见性（优先级 1，域 A 体验）

- **目标**：一屏可见课程数显著提升（量化判据见 P4：基线 ×1.5 以上、>12 字符课名默认宽度不截断）；长课名不再被固定构件挤没。
- **涉及文件**：`src/renderer/components/CourseTree.tsx`（动作键 hover **纯 CSS** 显现——DOM 不动，见 P2/P4 的钉子约束、副行让位策略、紧凑变体 prop）、`src/renderer/components/CourseBrowser.tsx`（**若侧栏改 hover 显现，全屏侧须同步同款处理**——SKILL.md:101-102「侧栏与全屏浏览页必须一致」；全屏三键常显于 `CourseBrowser.tsx:358-374`）、`src/renderer/components/MyStudyPanel.tsx`（组内传紧凑变体）、`src/renderer/App.tsx:459-654`（侧栏头部区压缩）、`src/renderer/style.css`（紧凑行度量——全部走既有 token，不新增刻度值；`tests/style-scale.test.ts:346/388` 两条侧栏 padding 存量按「只减不增」纪律清理）。
- **验证方式**：四门禁 + `tests/components/ui-conventions.test.tsx`（课程三键顺序等约定不回归——hover 必须纯 CSS，见 P2/P4）+ SKILL.md §7 实拍实量（`npm run build` + `node scripts/ui-shots.mjs`，用 `scripts/ui-probe.mjs` 测改前/改后「一屏可见课程数」两个数字写进提交信息，判据见 P4）；不新增断点。
- **规模预估**：约 1-1.5 天。

### 批5 — 全屏学期筛选闭环（优先级 1，域 B）

- **目标**：全屏 CourseBrowser 学期选项=平台目录 ∪ 本地去重；全屏内可一键去刷新其他学期；两处 select 语义文案对齐。**口径按 D2 裁决执行。**
- **涉及文件**：`src/renderer/components/CourseBrowser.tsx`（props 加 termOptions、select 选项并集、空态引导/「去刷新」动作、title 文案）、`src/renderer/App.tsx:410-429`（传 termOptions + 关闭浏览器触发 chooseRefreshTerm/refreshTree 的编舞）、`tests/components/course-browser.test.tsx:110-122`（更新本地去重钉子为并集口径，测试只增不减）、`tests/components/semester-refresh.test.tsx`（保持绿）。
- **验证方式**：四门禁；**桥面契约不变**（`listTerms`/`setRefreshTerm` 已存在，本批不新增 IPC 方法）——按 AGENTS.md「改了 IPC 契约/桥面才跑 smoke」，本批不跑 smoke，理由记 PROGRESS；真机走查（纳入 §5.3）：登录后全屏学期下拉出现平台全部 8 学期、选中未收录学期给如实空态、空态动作能关窗并带上 acteId。
- **规模预估**：约 1 天。

### 批6 — harvest 往返恢复编舞（优先级 2，域 C）

- **目标**：全屏点「抓取课时目录」返回后，刚抓的课自动展开、开组、滚进可视区，搜索词恢复；快照首跑不再误清展开态；幽灵选中被守卫。**前置人工确认项：P17 的 sessionStorage 跨源存活实测（打包环境跑一次 harvest 往返读 `seu-summary.ui-state.v1`）——批准后先做此验证再启动本批；若不能活，本批方案降级为「outcome 通道 + 主侧快照」，见 §6。**
- **涉及文件**：`src/renderer/App.tsx`（PersistedUiState 加 focusedCourseId + query、harvest 成功分支编舞 `App.tsx:1633-1641`、保存 effect 树未加载分支 `1615-1617`、挂载恢复校验 `1526-1534`、sidebar scroll helper）、`src/renderer/hooks/use-tasks-domain.ts:107-151`（createAndRun 存在性前置）、`tests/components/app-shell.test.tsx`（扩展往返恢复用例：expanded 保留、焦点课滚动、幽灵选中清除、query 恢复）。
- **验证方式**：四门禁 + app-shell 新用例；真机走查（纳入 §5.3）：全屏抓目录 → 返回 → 该课程可见且选中行在可视区、搜索词恢复（P17 存活检查同机完成）。
- **规模预估**：约 1-1.5 天（不含 P17 若失败的降级工程）。

### 批7 — 其他 UX 收尾（优先级 2，域 F）

- **目标**：库迁移确认闸门；B 站扫码冻结态与二维码失败死胡同；笔记内阅读态与任务筛选跨 tab/往返恢复；提示小字按 SKILL §2 收敛。
- **涉及文件**：`src/renderer/components/SettingsPanel.tsx` + `src/renderer/hooks/use-config-domain.ts`（P27）、`src/renderer/components/BiliImportDialog.tsx`（P28/P30）、`src/renderer/components/NoteViewer.tsx` + `TaskPanel.tsx` + notes 域/PersistedUiState（P29）、`src/renderer/style.css` + `MyStudyPanel.tsx`（P31）、对应组件测试。
- **验证方式**：四门禁 + 相关组件测试；P27/P28/P30 的 Dialog/按钮行数约定过 `tests/components/ui-conventions.test.tsx`；**P31 收敛验收（二轮修订补口径）**：`style.css` 中 `.study-hint`/`.settings-hint` 独立定义删除、MyStudyPanel 分组空态改用 `.msg`，改前/改后按 SKILL §7 各实拍一张对照（视觉一致、定义只剩一处）。
- **规模预估**：约 1.5-2 天（五项独立，可拆多个提交）。

---

## 4. 决策项（请裁）

| # | 决策 | 选项 | 推荐 | 理由 / 备选 |
|---|---|---|---|---|
| **D1** | 重启后非终态任务的处置（P18） | A. 诚实失败 + UI 提供重试（推荐） B. 自动恢复入队 | **A** | B 有「用户本想放弃的行被自动续跑扣费」的边界（ASR/API 计费），个人工具里自动花用户钱的默认不可接受。A 的「重试不丢进度」有已读码证实的逐 stage 口径（二轮修订补）：sweep 必须 `markFailed(id, row.state as Stage, ...)` 把当前 stage 写进 failed_stage（否则 `resumeDecisionFor`，`ipc.ts:200-205`，不降级、从 fetching_course 从头下载）；降级后从失败 stage 向下找第一个「输入就绪」的 stage 续跑（`src/main/tasks/resume.ts` 的 `degrade`）——**已下载的视频流完整、已提取的音频文件在、B 站字幕快路径标记，都会复用；缺失/过期才降到对应生产 stage 重跑**。备选 B 若 Andiii 明确想要「无人值守续跑」再走 |
| **D2** | 全屏学期筛选口径（P6/P8） | A. 选项改「平台目录 ∪ 本地去重」并集（推荐） B. 维持本地范围、界面明示口径 | **A** | 与 2026-10-07 验收标准#3 字面一致，也直接消解用户「看不到所有学期」的观感；P10/P11 顺带解决。B 更省事但把「app 比网站少东西」变成显式告知，观感更差 |
| **D3** | 发布节奏与交付 mechanics | A. 批1/批2 落 master 后即 bump 发版，不等其余批（推荐） B. 全部批次攒完一次发 | **A** | 批1/批2 都是用户已踩到的必炸级（打包转写 100% 炸、排队永久卡死），修复价值随时间衰减；其余批是体验优化，晚几天无感。**交付 mechanics（二轮修订补，按仓库 release 纪律）**：执行批在 package.json 建议 bump **0.7.17**（当前 0.7.16）、CHANGELOG [未发布] 折叠为 [0.7.17] 条目、README 版本号同步，一个 `chore(release)` 提交；按 `scripts/release.md` 走完（tag + push master/tag + gh release 两资产 + latest.yml 与 artifactName 一致性自检——该 404 链刚在 `b79183a`/`fc1a43f` 修完，feed 通道本身可用）。**已装 v0.7.16 的 Andiii 经自动更新拿到 0.7.17**（electron-updater 只比最新 release，不必逐级升）；装后按 §5.3 清单走查。备选 B 省一次打包 |
| **D4** | 侧栏宽度刻度是否登记 SKILL §1（P1/P3） | A. 在 SKILL §1 补一行登记 `--sidebar-width` 两档（推荐） B. 不登记，width 不在 SKILL §1 强制范围 | **A** | SKILL §1 只强制 gap/line-height/letter-spacing 取 token（SKILL.md:37-42），width 确实不在强制范围，但「同一角色只允许一处定义」的精神覆盖宽度——登记一行成本零，且批3 会更新 style-scale 的一个钉子（:529），顺手把口径写清避免下次又把 304 当常量。备选 B 也可接受，执行时按 AGENTS.md 记 PROGRESS |
| **D5** | 侧栏可调宽/密度整改是否过 spec §9（P1/P4/P5） | A. 不过 spec，PROGRESS.md 记录理由（推荐） B. 先补 spec §9 再实现 | **A** | 判断依据：这是实现层交互与信息密度优化，不新增用户可见承诺（无新披露、无新数据流、无产品边界变更），spec §9 纪律针对的是「新增任何用户可见承诺」。若 Andiii 认为它改变「宽屏布局既定约定」的对外口径，则按 B 先补一句。D2 若选 A 同理（仍是「刷新口径与网站对齐」的延续，2026-10-07 批4 已按不过 spec 处理过） |

**已按 AGENTS.md「纯实现细节选更简单方案」直接定、不抛回的点**（理由均写入上批批次说明）：P21 首任务等首个 stage 事件再亮卡（不新增 'starting' 状态值）；P27 补共享 ui/Dialog 确认 + 按钮改「迁移到…」；P28 扫码期禁用（非隐藏）分P 选择区；P29 只持久化 view 与任务筛选、滚动位置不做；P30 失败时给 qrUrl 文本 + 「重新获取」按钮；P12 焦点课程进 PersistedUiState 但 courseBrowserOpen 不持久化（2026-09-13 决定仍成立）。

---

## 5. 红线与约束

### 5.1 不得破坏的钉住测试与规范

- **`tests/style-scale.test.ts`**：批3 会**有意更新一个钉子**——:529 的 `--content-max-wide: 1248px` 在宽度参数化后变成等值 calc 表达式（钉住语义不变，属规范变更，执行时改钉子并在 PROGRESS.md 记录理由）；:553-559 的 qa-dock 公式钉子只钉四个片段、不含 304px，换成 `var(--sidebar-width)` 后全绿、**不动**（二轮修订订正：此前误判两个钉子都需改）。该文件其余钉子（var 先定义、gap/line-height/letter-spacing 档位、padding allowlist 只减不增、宽屏零 min-width、.md-list block）**不许动**。
- **`src/main/window-zoom.ts` + `tests/window-zoom.test.ts`**：缩放公式四性质（基准 1600 归 1、窄窗不缩小、cap 2.5 封顶、非正/非有限输入归 1）不许动；批3 拖拽用 clientX 与之无耦合（P3 已论证）。
- **`tests/fake-bridge-contract.test.ts` / `src/shared/bridge.ts` / `scripts/smoke-cdp.mjs` EXPECTED_BRIDGE**：本方案各批**默认不新增 IPC 方法**（批5 复用 listTerms）。唯二例外都属「新增方法」而非「改返回结构」：批2 若选 P19(b)/P20 的「问 main」方案（新增队列深度查询方法）——则必须 `src/shared/bridge.ts` + preload + 上述两处 EXPECTED_BRIDGE 三方同步并跑 `npm run smoke`（AGENTS.md 纪律，拿不准就跑）。
- **`tests/ipc.test.ts`**（最重契约测试）：批2 若动 tasks 相关 handler 行为，保持返回结构/错误分类契约。
- **`tests/components/ui-conventions.test.tsx`**（课程三键顺序、弹层按钮行数、工具行分组、按钮标签不折行）：批4/批7 改 CourseTree/SettingsPanel/BiliImportDialog/CourseBrowser 时必须保持绿——其中课程三键钉子（:64-69，`.course-row-head .pin-btn` 数量 3 + aria-label 顺序）与 SKILL.md:101-102「侧栏与全屏一致」共同决定：批4 的动作键 hover 显现**只能纯 CSS（DOM 不动）**，条件渲染或收进「…」都会红（见 P2/P4）。
- **`tests/components/semester-refresh.test.tsx`**（侧栏刷新学期选择器行为）：批5 只动全屏浏览器，侧栏选择器行为不变，该测试须保持绿。
- **`tests/release-artifact-name.test.ts`**：与本方案无关，但任何批次不许顺手改发布配置。
- **`docs/skills/ui-layout/SKILL.md`**：改 renderer 样式前必读；批4/批7 的验收走 §7 实拍（`npm run build` + `node scripts/ui-shots.mjs` / `scripts/ui-probe.mjs`）；**不新增宽度断点**（宽屏方向零 min-width 钉子）；新增宽度刻度按 D4 口径处理；空态/提示小字收敛遵守 §2「同一视觉角色只允许一处定义」。
- **AGENTS.md 红线**：不改 `name`/`appId`/userData（`edu.seu.summary`、`%APPDATA%\seu-summary`）；不开自动上报/埋点；打开外部网址只走 main 侧固定常量（本方案无外部链接新增）；用户数据（Library/）不入 Git；测试不许 skip/todo/删断言/mock 关键路径，测试数只增不减；busy 视觉只有「文案加省略号 + disabled」一种形态；模态层统一共享 `ui/Dialog`；笔记字段用户可见文本经 MdLite/InlineText 渲染。
- **声明层纪律**：本方案不新增用户可见承诺；若执行中发现需要新增（如 D2 选 B 的「筛选=本地范围」界面说明），先进 spec §9 再落实现。

### 5.2 本方案执行时的通用门禁

每批：`npm run lint && npm run typecheck && npm test` 全绿才提交；动桥面的批加跑 `npm run smoke`（AGENTS.md 钉死纪律）；改了 renderer 可见样式的批按 README 截图防腐烂纪律评估是否重跑 `node scripts/readme-shots.mjs`（批3/批4 改侧栏可见样式——hero/tasks 等侧栏机位会含侧栏，**需要重跑**，与 2026-10-07 收尾同款处理）。

### 5.3 整体验收：六条原话销号清单（给 Andiii 装机走查）

> 对照 `2026-10-07-semester-sync-with-platform.md` §5 的先例——每批各自的「验证方式」之外，最终由 Andiii 在装机环境逐条销号。**第 0 条先做**（P17 实测，决定批6 怎么走）。

| # | 用户原话 | 走查动作 | 通过判据 | 依赖批 |
|---|---|---|---|---|
| 0 | （前提验证） | 打包环境跑一次 harvest 往返，读 `seu-summary.ui-state.v1` | 往返前写入的 expanded/currentLesson 往返后仍在 | 批6 前置 |
| 1 | 侧栏不能拖宽 / 课名看不全 / 密度低 | 拖分隔条调宽（双击复位）；重启App宽度记忆；看长课名与一屏课程数 | 宽度 240-480 连续可调且重启保持；>12 字符课名默认宽度不截断；「我的学习」一屏课程行数 ≥ 基线×1.5（基线数字见批4 提交信息） | 批3/批4 |
| 2 | 全屏学年学期选择像没更新 | Ctrl+K 开全屏浏览，看学期下拉 | 平台全部 8 学期可见（含未收录的）；选空学期给如实空态 + 「去刷新」动作能关窗并带上该学期 | 批5 |
| 3 | 全屏点「提取视频」返回后要重新找课 | 全屏浏览点某课「抓取课时目录」→ 等往返返回 | 返回后该课程所在组展开、课程行滚入可视区、搜索词恢复；无需手动找课即可点「创建并运行」 | 批6（以 #0 为前提） |
| 4 | 排队转写好像是假的 | 连提 2-3 个任务看排队推进；再杀进程重启 | 会话内排队逐个自动推进（现状即如此）；重启后在跑/排队行如实失败并可一键重试，重试从断点续（已下载视频/已转写分片复用）；pending 行「启动」可点；话术不再谎称「自动开始」 | 批2 |
| 5 | 音频提取失败 ffprobe-static | 装 0.7.17（或 dist 版）后跑一个真实课时到抽音阶段 | 全程过抽音无 MODULE_NOT_FOUND；出厂 asar 与 out/main/index.cjs grep 无两个 static require | 批1 |
| 6 | 「还有很多问题没被发现」 | 资料库「迁移到…」有确认弹窗；B 站扫码期分P 不可改；切 tab 回笔记保留五视图；任务筛选保留 | 四项均按批7 修法表现；提示小字实拍与改前一致 | 批7 |

---

## 6. 本轮范围外遗留

1. **P17 降级工程**：若实测（§5.3 第 0 条）sessionStorage 跨 file:// ↔ 校园域往返不存活，快照载体需改主侧（IPC 存 userData 或 harvestRuntime 顺带带回）——动存储架构，另开方案。
2. **hash 路由承载 UI 状态**（P16）：fragment 是否触发 will-navigate 本轮未实测；要做先补 will-navigate 同文档 fragment 放行 + 钉住测试。
3. **P11 存量 term 标注「（旧数据）」/按学年归组**：若 D2 选 A 后观感仍差，再做；当前文档已接受的迁移态。
4. **「全部学期」一键刷新**：2026-10-07 D5 已记候选，本方案不重开（8 学期 × 最多 9 页的进度诚实性与取消语义成本高）。
5. **侧栏 600+ 门课的渲染性能**（150 条分块现状）：观察项；若批4 后仍卡再议虚拟滚动。
6. **`registerIpc` activate 队列交接**（Windows-only 休眠路径）：既往已记候选，不修。
7. **P21 的「取消排队」按钮最终去留**：随批2 与 P18 策略联动定，若 D1 选①（诚实失败）则该分支的存活价值进一步下降，可直接删。

---

*审批通过后按批执行（每批：实现 → 门禁自跑 → 提交），完成后 PROGRESS.md 记账。D1/D2/D3/D4/D5 五项待裁；批1/批2 的优先级不依赖任何裁决（修 bug 本身），但批2 的 sweep 策略依赖 D1。**建议的执行顺序**：先做 §5.3 第 0 条（P17 实测，成本低、决定批6 怎么走）→ 批1 → D1 裁决 → 批2 → 批3/4 → 批5 → 批6 → 批7；D3 若选 A，批1/批2 后即按 release 纪律发 0.7.17。*
