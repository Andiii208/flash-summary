# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的精神，版本号遵循 [SemVer](https://semver.org/lang/zh-CN/)。

## [未发布]

> 方案：docs/plans/2026-10-18-ux-audit-remediation.md **批1 + 批2 + 批3**（Andiii 试用 0.7.16 报障「音频提取失败: Cannot find module 'ffprobe-static'」——打包版每次转写必炸，high；「排队转写功能好像是个假的，无法使用」——重启后任务永久卡死 + UI 自锁，high；「左侧课程树不能拖动调整宽度，课程名字看不全」——侧栏宽度写死 304px，medium）。三批都不动 IPC 桥面（smoke 不适用）。

### 修复

- **打包版转写 100% 炸在抽音阶段（P22-P24）**：根因是两套二进制解析机制并存——`ffmpeg.ts` 自带的 `requireBin()` 直接 `require('ffmpeg-static'/'ffprobe-static')`，而这两个包只是 devDependencies、又被 `build.files` 显式排除出 asar；`extractAudio` 探时长时又没透传 ffprobe 路径，回退 require 在打包后必然 MODULE_NOT_FOUND（ffmpeg 不炸只是因为所有调用点都注入了 `deps.ffmpeg`，唯一漏传的恰恰是 ffprobe 的内部探针）。修复：① 删掉 `requireBin`，`probeMedia/hasAudioStream/extractAudio/extractKeyframes(FromUrl)` 的可选路径参数默认值统一取 `binaries.ts` 的 `ffmpegPath()/ffprobePath()`（packaged-first 单一事实源，从调用形状上杜绝漏传）；② `extractAudio` 探时长显式透传 `ffprobePath()`；③ `binaries.ts` 去掉两处 npm require 回退，resources 二进制缺失时抛带期望路径（`<resources>/ffmpeg/<name>.exe`，extraResources 布局）的错误——不再把「打包缺失」伪装成「模块缺失」。dev 与测试环境仍解析 node_modules 里的同款二进制（按路径探测，零 require、零 electron import；打包运行时走不到该分支）。
- **重启后排队/在跑任务永久卡死，UI 跟着自锁（P18-P21）**：任务队列是进程内存态，而任务行是唯一持久化状态，启动时两者没有任何同步点——自动推进只挂在运行中任务的成功回调上，崩溃 / 重启 / 自动更新「退出即装」之后都不会触发，DB 里的任务行永远停在「排队中」，界面照显排队、永远不会动（用户报障「排队转写好像是假的」的根因）；卡死的行还会让「运行中」状态永真，把排队行「启动」与失败行「重试」挡死。修复（诚实失败 + 用户重试，不做无人值守自动续跑——自动续跑会在用户不知情时花 ASR/API 的钱）：① **启动即结算**：应用启动时把上次中断的非终态行标记为失败，**它当时所在的阶段原样保留**（已下载的视频、已提取的音频、B 站字幕快路径在续跑时都会复用；只有产物缺失或过期才自动从更早的阶段重跑）——失败原因如实写成「上一次运行被中断（应用重启或异常退出）——点「重试」继续；产物缺失或过期时自动从更早阶段重跑」，不谎称「已取消」；② **UI 解锁**：排队行「启动」与失败行「重试」不再被「有任务在跑」禁用（主进程本就有界/同课/重复入队校验，点排队中的行会得到如实的「该任务已在队列中」），按钮提示也不再谎称「队列忙碌，轮到它会自动开始」；③ **口径统一**：队列满座时的提示数字取自主进程真实队列深度，渲染层原样展示，不再两边各说各话；④ **首任务不再假排队**：刚创建的任务不再闪一张「排队中（等待当前任务完成）」的卡（队列里并没有别的任务在它前面），改为等第一个阶段事件到达再亮卡。

### 改进（门禁）

- **bundle 零 require 闸门（P25）**：`scripts/verify-asar.mjs` 新增断言——出厂 `out/main/index.cjs` 与 `app.asar` 不得出现 `require("ffmpeg-static")/require("ffprobe-static")`（两种引号风格都覆盖；路径段拼接如 `join("node_modules","ffmpeg-static",…)` 不会误伤）。v0.7.16 带病出厂正因为四门禁看不到这条：测试跑在 dev 语义里，require 本来就能解析。
- **packaged 布局单测（P25）**：新增 `tests/media-binaries.test.ts`（stub `process.resourcesPath` 造「有/无 ffmpeg、ffprobe.exe」两种布局，断言 resources 优先、缺失报清晰错误且不出现 Cannot find module、缓存重置缝生效、dev 布局路径探测）。测试 1635 → **1639**（文件 146 → **147**）。
- **文档订正（P26）**：`binaries.ts` 旧注释称 `process.resourcesPath` 仅打包后存在——实测 dev 下同样存在（指向 electron dist resources，无 ffmpeg/ 子目录），已按事实改写；README/ARCHITECTURE 中「ffmpeg-static/ffprobe-static 已打包进安装包」的表述同步订正（进 asar 的是 out/，二进制走 extraResources）。

### 改进（体验）

- **侧栏宽度可以拖了，而且记得住（P1/P3）**：左侧课程树此前写死 304px——课名被固定构件挤到省略号，而宽度维度从未引入（无拖拽入口、无记忆）。现在侧栏右缘多了一条 4px 的分隔条（光标变为左右拉伸）：按住拖动即可在 240–480px 之间连续调宽，**双击分隔条复位**默认宽度；宽度与「侧栏收起」记在同一份会话快照里，抓取课时目录/登录往返返回后保持（冷启动仍落干净主页，与既有口径一致）。顺带修掉一个结构性隐患：内容盒宽度与追问坞的宽度公式此前都把 304 当常量写死，侧栏一动它们就会静默算错——现在三处同源引用同一个宽度变量，拖宽时内容轴与追问坞同步收窄/重算（实拍：拖宽后 1440/1920 级窗宽下追问坞与笔记列零重叠；默认 1280 窗拖到最宽时坞落到 200px 下限、可能轻贴笔记列，点坞头一键可折）。测试 1654 → **1659**（文件 149 不变）。

## [0.7.16] — 2026-10-10 · 自动更新下载 404 修复 + 发布流程加固

> 方案：docs/plans/2026-10-10-updater-feed-fix-and-release-pipeline.md（Andiii 全面复审「之前强调的问题是否都准确解决 + 自动更新是否正常可用」→ 实锤 v0.7.13 起的更新链路「检查能过、下载必挂」，D1-D4 全按推荐）。

### 修复

- **自动更新「下载并安装」必然失败（自 v0.7.13 起，三个版本全挂）**：设置页点「检查更新」能看到新版本，点「下载并安装」却必然失败——`latest.yml` 里写的安装包文件名是连字符版（`Flash-Summary-Setup-0.7.15.exe`），GitHub Release 上的实际资产是点号版（`Flash.Summary.Setup.0.7.15.exe`），electron-updater 按 feed 里的名字拼下载 URL，请求一个不存在的文件（实测 404）。根因：产物名含空格时，electron-builder 把空格换**连字符**写进 latest.yml，而 GitHub 上传资产时把空格换成**点**，两边规范化方式不一致。修复：`build.artifactName` 显式写成无空格的点号名，本地产物 / latest.yml / GitHub 资产三者从此同名。**v0.7.15 的 feed 已在线上订正**（只改 358 B 的元数据、未动安装包），0.7.14 用户现在即可正常更新到 0.7.15。
- **下载失败不再把内部 URL 与堆栈印在设置页**：此前下载失败（含上述 404）会把一长串含上游 URL 与打包堆栈的英文原样显示在「更新」状态行。现在与检查失败同一口径——状态行只显示一句人话，原始详情只进本地日志。

### 改进（发布流程）

- **发布清单新增「安装包 URL 必须 200」自检**：从刚上传的 latest.yml 取 `path` 拼出真实下载 URL 打一发，404 即发布未完成——这正是此前三个版本失守的缺口（旧清单只验「latest.yml 资产在不在」，没人验它指的安装包可达不可达）。
- **订正发布清单里的错误结论**：旧结论「latest.yml 的 path/url 是 electron-builder 按规范化后的名字写的，天然自洽」是错的，且它放行了三个版本的发布；现补完整根因与防复发闸门。
- **新增离线一致性测试**：断言 `build.artifactName` 渲染后是 GitHub 安全名，且工作区 `release/latest.yml`（若存在）的 `path`/`url` 与它逐字一致——单测注入的假 updater 碰不到真实 URL，这道闸门落在构建产物上。测试 1632 → 1635。

## [0.7.15] — 2026-10-08 · 课程学期与平台同步 + README 门面落地

> 方案：docs/plans/2026-10-07-semester-sync-with-platform.md（Andiii 校园网试用报障：学期选择与网站不同步——无法选择 2026-2027 第二学期，也就无法总结第二学期的课程）与 docs/plans/2026-10-06-readme-screenshot-overhaul.md（README 门面整改，D1-D6 全按推荐）。

### 新增

- **课程学期与平台网站同步**：「刷新课程」现可按学期收录课程——侧栏「刷新学期」下拉直接列出平台网站的**全部学期**（`/v1/list/termYear` 目录，实测 8 个学期：2024-2025 至 2026-2027，每学期带「（当前）」标记），选中即只刷新该学期并记住选择（重启仍生效）。此前课程列表只拉当前学期、且学期筛选项由本地已收录课程生成——网站上可选但应用里选不到的学期（如 2026-2027 第二学期）既无法收录也无法总结。课程列表按 `acteId` 过滤（平台 field-verified；错误参数名会被平台静默忽略，已由测试钉住拼写）；单学期刷新默认拉满该学期全部页（20 页硬顶防呆，`courseListMaxPages` 用户设置仍为上限）。学期展示统一为「2026-2027 第二学期」中文标签（存量 `YYYY-YYYY` 旧数据原样兼容）；侧栏 meta 行与完成 toast 注明本次刷新的学期，空结果会说明是哪个学期为空，而非笼统的「平台返回了空列表」。学期目录加载失败时降级为「当前学期」单选、刷新按钮照常可用；「当前学期」= 不过滤的历史行为。

### 修正（截图管线，仅 dev 脚本）

- **README 配图重跑时实锤并修复 scripts/readme-shots.mjs / scripts/lib/ui-cdp.mjs 四个问题**：① 窗口操作按标题枚举会命中用户自己开着的同名应用窗口（钉窗误挪他人窗口三次）——改为按 spawn 出的进程 PID 精确过滤；② 运行中 zoom 静默掉回 1 导致 13 张里有 8 张只拍到 1433 CSS——改为每次重钉并轮询校验 CSS 视口锚点、每机位开拍前复校；③ 隐藏启动的窗口上 `Page.captureScreenshot` 永挂、`SW_MAXIMIZE` 只到 ~1707 物理宽（PowerShell 屏幕尺寸报 DIP）、PDF 导出 `getFocusedWindow()` 为 null——新增 `SEU_SHOW` 窗口接缝 + 按 CDP 物理屏尺寸铺满 + 截图「超时放弃+重试」封装；④ 隐藏窗封面图不解码使 views 裁条只剩 144px——两段式滚动修正。README 13 张配图已整批重建（侧栏机位带登录态与新学期选择行）。
- **一条 CI 负载假红**：ipc 测试文件用例变重后，既有的 `tasks:create` 用例在 CI 上超过 vitest 5s 默认超时——按仓库既有写法为该重量级 describe 设显式超时。

### 文档

- **README 门面重写**：旧版 186 行面向贡献者（功能表单元格 300–600 字、混内部批号与「试用实测」记录、「当前状态」是开发日志），访客三问（是什么/长什么样/去哪下载）全在第四屏以后，且全文零截图。新版 135 行：首屏 hero 实拍 + 一句话定位 + 按钮式下载入口；新增「界面一览」——真实界面截图 + 核心流程 GIF（浏览课程 → 导入即排队 → 笔记生成 → 追问 → 导图/五视图/PDF）；功能表压缩为一行一条；「当前状态」版本信息并入安装节；内部批号/P 号/装机走查项全部移除（发布史归 CHANGELOG、开发台账归 PROGRESS）。**声明层摘要（隐私与安全 + 合规与使用声明）逐字保留**，无任何新增用户可见承诺。
- **README 配图整批重跑**：`docs/assets/readme/` 13 资产（hero/任务/四视图裁条/全部课程/追问/导图/运行中/空库/闸门/B站×2/PDF 讲义/GIF）由 `node scripts/readme-shots.mjs` 一键重建（真库副本 CDP 实拍 + 窗口铺满物理屏 + ffmpeg 压缩，manifest.json 记账）；窗口铺满后 CSS 视口仍锚定 1600，构图不变、更清晰。
- **dev 脚本公共库抽取 scripts/lib/ui-cdp.mjs**：ui-shots 的 CDP 客户端/等待助手/闸门走查/钉窗等抽为共享模块，readme-shots 复用（纯机械重构）。顺带修一个 latent 缺口：ui-shots 的库副本从前不拷 attachments/，笔记页截图一直缺时间线配图。

### 已知问题（非本次引入，留待后续）

- scripts/ui-shots.mjs `--bili` 机位假设未登录态：dev userData 现有 B站会话时「导入并生成笔记」直接导入、不出二维码，20s 等待超时（与 HEAD 原版在相同条件下报错逐字一致）。
- scripts/ui-shots.mjs `--compliance` 的「导出 Markdown」选择器陈旧：该按钮已改为「复制 Markdown」，Markdown 导出收进「其它导出」菜单（同上，HEAD 版本同样失败）。
- 应用内校园请求在 Clash TUN 且未给 `seu.edu.cn` 加 DIRECT 规则时会被 Fake-IP 预检拦截（既有设计，README troubleshooting 有载）；预检放行需要能直连校园域名的网络。

## [0.7.14] — 2026-10-01 · 笔记穿插回归修复 + 检查更新 feed 修复

> 方案：docs/plans/2026-10-01-note-inline-images-and-updater-feed.md（Andiii 试用 0.7.13 实测两个问题：新版本生成的 B 站笔记截图不再穿插、全堆文末；点「检查更新」报 latest.yml 404）。

### 修正

- **时间线配图永不出现（v0.7.10–v0.7.13）**：`TimelineCards` 的贪心配图分配 `useMemo` 化（P32，`91b8e31`）时依赖数组漏了 `attachmentVersion`——附件懒加载首渲染全部未解析、分配结果为空，解析完成后的版本 bump 无法触发 memo 重算，时间线卡片永久停在零图态，截图全掉进文末「课堂画面」图集（0.7.8 及更早逐渲染重算，所以是穿插的）。同型第二处 `NoteViewer.imageCoverage` 令体检面板误报「时间线均无配图」。存量笔记无需重新生成——切换视图 tab 卸载重挂即自愈，修复后打开即正确。回归测试为全仓首处懒加载时序快照对（getAttachment 先 undefined → attachmentVersion bump → 断言插图回到卡片），反向验证已做实。
- **v0.7.13 检查更新 404（latest.yml 未上传）**：electron-builder 随包生成 feed 渠道文件 `release/latest.yml`，但发布命令只上传了 Setup exe（历史上 13 个 release 全都没传）——应用内「检查更新」报 `Cannot find latest.yml ... 404`，且发生在版本比较之前，属硬失败。已给 v0.7.13 Release 补传 latest.yml（与构建产物逐字节一致，electron-updater 请求的真实 URL 实测 200）；scripts/release.md §3 清单、§5 命令与 checklist 补上传步骤与发布后只读自检，堵住流程缺口。
- **检查更新失败呈现脱敏**：此前上游原始 message（含内部 URL 与 `createHttpError` 打包堆栈）被原样 IPC 到设置页状态行。现在原始详情只经注入的 onCheckFailure 进日志，UI 收分类短句（feed 渠道文件缺失 / 网络或发布服务器无响应）。不新增用户可见承诺、不动 IPC 契约结构。

### 工程与契约

- 测试 1599→1604：note-viewer 懒加载时序回归 3 例 + update 脱敏与渠道缺失 3 例（其中 1 例按新契约改写）。
- **测试基建（P13 flake 根治）**：收尾提交 `0d23570` 上 CI 实锤 `app-shell` P13 用例偶发红——0.7.13 把超时窗口 3s→8s 只治了标，竞态本身还在：弹层的 Esc 监听挂在 `useEffect`，而 `waitForSelector` 见到的是**已提交的 DOM**，同一 flush 队列未跑完时派发 Esc 会丢事件、随后 `waitForGone` 蹲满 8s 超时。修法：在「异步开弹层后立刻派发键」的两处（两条 P13）加 effect-flush 护栏——等 `useModalScrollLock` 把 `body.overflow` 置 `hidden`（同一组件内先于 Esc 监听声明、同一同步 flush 内先执行），再派发按键。测试数不变（1604）。

## [0.7.13] — 2026-09-30 · 发布前体检收口 + 仓库公开 + 检查更新

> 方案：docs/plans/2026-09-30-public-release-autoupdate.md（发布前第二轮流体检 + 仓库转公开 + 指向 GitHub Releases 的更新功能）。

### 新增

- **检查更新（指向 GitHub Releases）**：设置 → 关于与声明新增「更新」区块——手动点「检查更新」才会联网，只从本项目 GitHub Releases 读取版本与安装包信息（无使用数据、无后台检查）；发现新版本先弹层确认，下载过程显示进度，完成后可「立即重启安装」或「稍后」（已下载的更新包会在下次退出应用时自动装上）。安装包未签名，Windows 安装/更新时可能提示 SmartScreen（DISCLAIMER §8 已写明）。

### 工程与契约

- **新运行时依赖 electron-updater（MIT）**：THIRD-PARTY-NOTICES + LICENSES/electron-updater-MIT.txt 同步；桥面新增 `update` 组（check/download/install/onEvent），三个 invoke 均不接 URL（更新源钉死在 main 侧 UPDATE_FEED 常量）；smoke EXPECTED_BRIDGE 同步并增补 update:check 探针。
- **测试基建**：补完上次 H17 flaky 收尾漏掉的一半——waitForGone 的 3s 窗口抬到 8s（上次只抬了 waitForSelector），两条 P13 用例 it 级超时留量到 15s；全量 1572→1599。

## [0.7.12] — 2026-09-28 · 全项目体检整改（安全红线 + 文本纪律 + 契约防漂移）

> 方案：docs/plans/2026-09-28-full-project-health-audit.md（Andiii 要求发版宣发前做一次全方位体检：找屎山、汇总、出优化计划）。四路并行审计（main / renderer / shared+tests / 构建依赖文档）+ 全量门禁实测，30 项问题分九批修复，测试 1467→1572、smoke 40/40。

### 安全

- **B 站出站 URL 白名单（SSRF + 凭据外带）**：字幕轨 URL 此前来自 B站接口响应体、封面来自 view 响应体、短链是输入框透传，三者均可指向任意主机——带 SESSDATA 登录态的请求会把会话送到响应体指定的主机。现在 requestEnvelope / fetchImageAsDataUrl / resolveShortLink 入口统一过白名单（scheme 限 https、host 精确或前导点后缀匹配），短链改为解析 b23.tv 短码后自行规范化。
- **主进程 fetch 会话感知**：provider 总结/ASR 与登录探活改走 Electron net.fetch（跟随系统代理）。如实记账：Electron net.fetch 不支持 redirect:'manual'（electron#43715），而 school/bilibili 全链路带 manual，二者暂留 globalThis.fetch，待上游支持后收口。
- **CAS 登录假成功修复**：会话保存失败时不再记为登录成功（此前异常被吞、还写「session encrypted at rest」日志）。
- **测试缝隙打包门**：SEU_ANKI_PATH / SEU_PNG_PATH / SEU_SVG_PATH / SEU_PDF_PATH 加 app.isPackaged 门（注释自称 dev-only 实则打包后仍生效）。

### 修正

- **笔记文本渲染纪律（28 处）**：时间线条目、金句、章节标题/摘要、导图边标签与节点、PDF 讲义等模型自由文本此前直接插值，**加粗** / ==高亮== 会把字面符号印给用户；全部改经 MdLite/InlineText，SVG 内改走新 SvgInline（tspan 分段，跨行样式连续）。
- **切课残留笔记**：任务完成但新课无笔记时，笔记区不再显示上一课的内容。
- **PDF 不再可能永久卡死**：waitForImages 加 8s 超时兜底；PDF 与其它导出串行化（不再弹两个原生保存框）。
- **暗色主题荧光笔错色**：浅色系统上手动选深色时，==高亮== 不再用亮黄底铺暗色正文。
- **会话过期误判收紧**：普通 /login 平台跳转不再误报「会话过期」触发重登录。
- **九处按钮补在途态**：取消任务/取消排队/显示更多/B站退出/设置重试/缓存浏览/复制 Markdown/抓取课时目录/收藏，一律「文案加省略号 + disabled」。

### 工程与契约

- **假桥防漂移复位**：测试假桥的 as unknown as 降级为单次类型标注，补齐 5 个缺失方法、删幽灵方法；新增契约测试把 makeBridge ⇄ bridge.ts ⇄ smoke EXPECTED_BRIDGE 三方钉成一份。
- **两个零验证 handler 补测**（providers:test / settings:chooseCacheDir）；smoke CI 的 paths 过滤补上 notes 模块（改返回值形状必触发）。
- **schema 卫生**：at 空串不再静默降级为 0 秒；丢弃计数补 concept/formula/examCue/questionsAndGaps 四项口径（「被格式层悄悄丢了 N 项」不再少报）。
- **声明层如实化**：删除早已零引用的 Tailwind 许可残留行；ffprobe 许可由 MIT 订正为 GPL-3.0-or-later（实测二进制 --enable-gpl）；README IPC 62→66；测试计数 1467→1572。
- **main 进程卫生**：registerIpc 二次注册的状态分裂修复（任务取消/在跑守卫跨重注册有效）；日志 rotate 由每行一次改为每分钟至多一次；PPT 页附件 MIME 按魔数推断；四处静默降级补日志；下载流加写背压。

## [0.7.11] — 2026-09-23 · 宽屏吃空白整改 + 导图改版 + 仓库更名

> 方案：`docs/plans/2026-09-22-wide-screen-blank-space.md`（Andiii 试用反馈「未全屏和全屏显示效果纠结、放大后一半空白非常别扭」，深挖 + 业界调研 + 四批实施）。动因不是 bug：P28 缩放把内容等比放大的同时把右侧空白等量放大——最大化（视口 1600）下笔记页右侧空白 632 CSS px ≈ 1011 物理 px，占窗宽 40%；而窗口化时填充率反而更高（76% vs 60.5%）。

### 新增

- **任务面板宽档弹性轴**：`max-width: min(1248px, 100%)`（`--content-max-wide`）——宽视口撑满内容盒（右空白 412→34 CSS px 即盒边缘），窗口化窄窗自然回落，无新断点。
- **任务历史卡双列网格**：`auto-fill + minmax(600px, 1fr)` 列数随容器连续增减（视口 1600 双列 / 1426 单列）。
- **零课程首页双卡**：三步引导 + 数据流向说明并排（flex-wrap；文案逐字对应 DISCLAIMER 第 4/7 条——只发自配服务商、无开发者服务器不上报，完整条款指向「设置 › 关于与声明」）。
- **笔记正文装订线居中**：640 阅读轴不变，在「侧栏右缘 → 坞左缘」常驻槽位内水平居中（负值坍缩左对齐兜底）；P47「展开/折叠零布局变化」双态十项复跑持平。
- **追问坞 R1+ 升格**（Andiii「悬浮小球和小窗口还有没有更好」的回答：不换形态、做升格）：坞头 tab 化「追问 | 目录」（复用 `.seg-tabs` 基元与 NoteViewer 锚点契约）；宽视口（≥1500 CSS）hero 带不收球；高地档 `min(70vh, 680)`；空对话态建议问题 chips（章节数据现成）；长答案全宽查看（`.fullscreen-overlay` 基元 + scroll lock + focus trap + Esc 只关最上层）。
- **设置页两栏**：`auto-fill minmax(600px, 1fr)` 网格，Provider 块前置为第一格（没绑定整个应用不可用）。
- **小窗一次性轻提示（D7）**：视口 <1300 CSS 时顶栏下方一条 slim strip「最大化后看笔记更舒展」——不是弹层不拦路；点「知道了」或拖大到阈值即写 localStorage skip（拖大即见识过宽屏，不再二次打扰）。判据用 innerWidth（zoom 机制下 <1600 物理窗的视口就是物理宽的等价代理）。
- **两个全屏弹层解除 px 封顶**：「我的学习」`clamp(720px, 96vw, 1600px)` + 内部三组两栏（黑边空白 250 CSS px → ≤16）；「全部课程」`clamp(960px, 98vw, 1680px)`（内部 grid 自动多列受益）。导图两张卡不动（P51 fit 收敛态，宽度 clamp 待跟进）。

### 变更

- **思维导图去内部缩放 +「全图」浏览**（P51 导图，原误落在 [0.7.9] 节——0.7.9 从未单独发布、由 0.7.10 收编，本条随 0.7.11 归位；用户「不应该是在内部去放大和缩小呀，应该跟其他界面一样可以直接下滑……用户可以直接点击全图去看呀」）：页内导图改成普通内容块——按容器宽适合比例 + 16px 余量、页面原生下滑看完（旧的「固定高内部滚动盒 + Ctrl+滚轮缩放/拖拽平移」移除，「划不到底、图也不完全」的根因消除）；工具栏新增「全图」开近全屏浏览弹层（整张图完整在视口内，Esc 关闭）；面包屑的「全图」更名「返回整图」与之消歧；「适应窗口/放大/缩小/倍率」入口全部撤销。

### 修正与记账

- 任务历史卡双列的「卡内信息密度」低成本半实施（label 300px 硬帽改弹性+比例帽）；provider/模型 tag 显式不做——`TaskRowInfo` 契约无这两字段，补=动 IPC 桥面（台账记录）。
- 装订线居中兜底订正：坍缩点为视口 ≥1474 CSS（`100%` 是 tabpanel 内容宽不是视口宽），`--width=1100/1200` 两档实测坍缩左对齐、无负宽无溢出（方案 §6.7）。

### 文档与工程

- `window-zoom.ts` 文件头两条订正：① width 口径实测锁定为物理像素；② ZOOM_CAP 触顶（W>4000）后视口不再钉 1600——钉子注释「宽屏档永不可命中」是假命题（修复属 D10 待裁）；③ DPI 变化不重算 zoom 列入走查。
- `ui-probe.mjs`：--zoom 增任务页口径（面板空白 + 历史网格实列数）与宽屏 hero 不收球验收列；坞规格断言随 R1+ 更新（460/680）。
- SKILL.md：§2 seg-tabs 成员表、§3 宽屏方向改写为「连续弹性函数 + 缩放互补」、§5 坞规格更新。

现役测试数 **1467 用例（134 文件）**；lint / typecheck / test / build 四门禁 + verify-asar + smoke-cdp packaged 全绿（见 PROGRESS.md 发布记录）。

## [0.7.10] — 2026-09-21 · UX 优化第二轮（宽屏缩放 / 追问右坞 / 荧光笔等六批）

> 方案：`docs/plans/2026-09-21-ux-optimization-round2.md`（Andiii 试用 0.7.9 本地包后反馈六项 + 全站普查，六个批次 + D1–D10 按推荐）。台账逐批取证见 [PROGRESS.md](PROGRESS.md)。**本节同时收编未单独发布的 0.7.9**（0.7.5 收编 0.7.4 的先例：0.7.9 只构建了本地安装包、未 tag 未发布）。

### 新增

- **窗口级等比例缩放**：窗口放大后按物理宽度设 `setZoomFactor`（`z = clamp(W/1600, 1, 2.5)`，CSS 视口钉 1600，宽屏不再是「小界面 + 大白屏」而是逐像素复用 1600 窗口布局的放大版）；4K 以上封顶 2.5。PDF 导出前后自动保存/恢复缩放（讲义版式不被打乱）。
- **追问右坞**：追问从顶部 tab 改为右侧常驻对话坞——读笔记时提问不用切页；≥1400 CSS 时常驻并列在内容区右侧（吸干宽屏空白），更窄时退化为固定位置悬浮窗，可折叠成入口钮。顶部 tab 相应移除（Ctrl+3 顺移为设置）。
- **行内荧光笔高亮**：笔记里 `==关键句==` 渲染为荧光笔底色（`<mark>`），屏幕/PDF 同底色；Obsidian 导出直通（`==` 正是其原生高亮语法）。仅 overview / methodology 两个散文字段、每篇 ≤6 处（prompt 规约同款约束）；旧笔记不回溯，要高亮需主动重新生成（prompt 版本 6→7）。
- **思维导图放大入口**：工具栏加「放大 / 缩小」按钮与缩放倍率显示（能力此前的快捷键保留）。
- **B 站封面完整显示**：封面按 16:9 比例呈现，不再被 3.2:1 横幅盒裁掉约 44% 图高；证据图 / 时间线缩略图 / 导入预览同口径按比例显示。
- **图集空态自救入口**：「重新获取画面」按钮（B 站源），重新运行任务再抽一次帧。
- **体检补两项指标**（info 级）：章节覆盖率、时间越界可见化（存量旧笔记的外推时间不再无声）。

### 修复

- **追问门禁**：没有笔记的课时不再接受追问（输入不可用 + 主侧拒绝并提示先生成笔记）；原先的无材料通道（回答不依赖课时内容的一般性问题）按用户要求移除。
- **Provider 保存失败不再清空表单**（Key 不用重打）。

### 性能与工程

- **转写预算守卫**：生成链路与润色/追问共用 24k 字符预算（`shared/notes/limits.ts` 单一事实源）；超长转写全域抽稀（首中尾覆盖）并在重生成 toast 明示「已按预算抽样」。
- 时间线配图贪心分配 memo 化；删 1600 宽屏档死代码（缩放方案下永不可命中）。

现役测试数 **1420 用例（132 文件）**（0.7.9 收口 1392，本轮 +28）；lint / typecheck / build / smoke 39/39 全绿。

---

## [0.7.9] — 2026-09-21 · UX 整改（批1–批6 + 补批）+ 独立审计补齐 + 作者入口

> 方案：`docs/plans/2026-09-20-ux-issues-remediation.md`（Andiii 试用反馈 25 条 → 六个批次 + 模型设置两项化补批）。台账逐批取证见 [PROGRESS.md](PROGRESS.md)。本节覆盖 2026-09-20/21 两天的全部未发布工作：批1（数据保全）/批2（笔记体检与补全）/批3（主进程失败可见性）/批4（引导与信息架构）/批5（渲染层细节）/批6（观感与布局）/补批（能力面两项化），以及随后一轮独立审计的逐条补齐（见文末「审计补齐」）。**2026-09-21 收口：上述七个执行单元全部落地**，收口时实跑 lint / typecheck / smoke 38/38 全绿；现役测试数 **1392 用例（131 文件）**（收口时 1389，其后按 Andiii 要求加「关于与声明」作者入口 3 条）；发布版本 **0.7.9**。

### Added

- **「关于与声明」加作者 GitHub 主页入口**（2026-09-21）：`settings:openAuthor` 无参 IPC——地址只存在于 main 侧（`src/shared/author.ts`），渲染层拿不到 URL（与反馈表同一条红线）；面板新增「作者」行与入口按钮，没给回调就不渲染。
- **定向补全通道 `notes:repair`**（批2, P2）：对**已存盘**的笔记按体检问题返修一次——不发图片、只跑一次、warn 数没下降就保留原稿不存新版本；渲染层体检面板在「重新生成此笔记」旁多一个「按体检结果补全」。
- **能力解绑 `providers:unbind`**（批4, P14）：取消勾选的能力随保存真的解绑，列表徽标与任务管线同时停止使用它。
- **「我的学习」全屏展开**（批4, P9）：标题旁入口 + `Ctrl+M`，形制与全屏课程浏览器同构（滚动锁 / focus trap / Esc / 关闭键 / 选中即关闭）。
- **B 站封面回填 `notes:backfillCover`**（批3, P1）：导入时抓失败的封面可重新获取；导入日志补 `cover=ok|fetched-failed|skipped`。
- **Obsidian 整课导出失败清单**（批3, P23）：返回并逐条记录每篇失败原因，toast 报「N 篇失败：〈原因〉；详见日志」，不再只有一句「跳过 N 篇」。
- **近全屏模态基元 `.fullscreen-overlay`**（批4）：四个自绘弹层共用一份覆盖层语法（`z-index: 40` 全站只剩一处），并新增「最上层模态才响应 Esc」的判定（批1 验收项「Esc 只关一层」）。
- **migration 013**（补批）：删除老库里遗留的 `text` 能力绑定行；能力面收敛为 ASR + 多模态两项，追问改走多模态绑定。
- **`tests/docs-consistency.test.ts`**：把 README 的测试数/文件数声明钉到实测计数上（收口时不再靠人记得改）。

### Changed

- **重新收割不再删有产出的课时**（批1, P20）：notes/transcripts/keyframes/ppt_pages/tasks/qa 任一有行的课时永不删、行名不被平台序号漂移改写；收割侧与任务侧 catalog refresh 共用 `lessons/catalog.ts` 的同一份判定，漂移落 `harvestLessons drift (kept):` / `task catalog drift (kept):` 日志。
- **全屏课程浏览器里点「导图」不再被遮住**（批1, P13）：先关浏览器再开地图弹层（弹层 DOM 顺序兜底），点了就有可见反应。
- **任务在跑时拒绝更换缓存目录**（批1, P21）：与 `chooseLibrary` 同一道守卫，提示先取消或清理。
- **笔记体检口径统一**（批2, P3/P7）：返修复检与前置体检同一把尺子（含证据/转写命中率）；`notes:latest` 带上转写命中率，查看器徽标与升级列表同源。
- **批量升级三连**（批2, P4/P5/P6）：每行显示真实失败原因、成功后刷新当前笔记、重试不再重跑已完成的课时。
- **超时话术**（批3, P22）：区分校园网慢与生成侧 10 分钟上限，并给出下一步（换更快的模型 / 缩短视频 / 少发图片）。
- **新用户引导**（批4, P8）：首启表单默认含多模态，ASR 空模型时给一行可见原因而不是静默 disabled。
- **导图排版**（批6, P10/P11/P12）：回到 640 正文列（五视图同轴）、SVG 元素盒随缩放（幽灵横滚条消失）、笔记宿主给确定高度（工具栏不再被滚出视口）；宽屏（≥1600px）列表页加宽，吃掉右侧空白（阅读列仍 640/860）。
- **扫码等待期间主按钮禁用**（批5, P15）：过期/失效子态恢复可点（否则唯一出路是关掉对话框重开）。
- **段落/tldr 走同一套 markdown 判据**（批5, P18）、**知识结构树补全 ARIA 树**（批5, P19）、**导图搜索零命中空态**（批5, P16）。

### 审计补齐（2026-09-21，同一未发布节内）

- 批1 验收项「Esc 只关一层」补上实现与用例（最上层模态才响应 Esc，含确认弹层压在自绘 overlay 之上的情形）；任务侧 `task catalog drift (kept):` 日志补上走真实装配的用例；P21 守卫文案改为全等断言。
- 订正三处与代码事实不符的陈述：`play_ref` 恒等于 `String(index)`（冻结它的真实效果只在 title 上）；「带产出的行不被覆盖」收窄到 SEU 课时目录的两条 writer；存盘补全路径上「只差证据命中率」的笔记会因死引用被丢弃而命中率回到 100%（判定与 toast 同一把尺子）。
- 补上批2 渲染层补全路径（toast 两条分支 / 在途守卫 / 成功后刷新）、批3 任务行超时话术、批4 首启 Provider 表单（smoke 实跑）与「解绑后管线不再用它」、补批「只绑过 text 的账号追问得到可执行提示」等此前无可执行验证的验收项。

## [0.7.8] — 2026-09-20 · 笔记体验整改 v4 + B 站原片跳转 + 证据引用攻坚 + A3 视觉供给链收尾

> 触发：Andiii 实测「花了上十分钟，结果产出一篇全是文字、没有任何截图的低质量笔记」。方案与全程取证：`docs/plans/2026-09-19-note-experience-overhaul.md`（综合主稿，与 `2026-09-19-note-visual-richness.md`、`2026-09-19-audit-remediation-plan.md`、`2026-09-18-non-lecture-and-long-video.md` 对拍后落地）。工艺规范同步见 `docs/skills/note-craft/SKILL.md` v2.1.0；spec §4/§5 已先行登记。**本版同时收编从未单独发布的 [0.7.7]（全面审查整改八批）——0.7.5 收编 0.7.4 的同款先例：一个安装包、两段整改，Release notes 覆盖两者。**

### Added

- **章节结构**（B1）：`Note.chapters [{at,title,summary}]`（3-8 章，默认 `[]`，旧笔记零迁移）+ prompt 9.13；`shared/notes/chapters.ts` 归章纯函数（首章之前的条目进未分组桶，空章不进阅读视图）；时间线按章分组渲染（章头 = 时间徽章 + 标题 + 一句话）；图集改为**按章分组的横向胶片条**（`shared/notes/frame-groups.ts`）；markdown/Obsidian 增「章节速览/章节」小节。
- **金句**（B2）：`Note.quotes [{at,text}]`（讲者原话逐字摘引，与 09-18 方案 highlights 同字段不建两份）+ prompt 9.14；复用 `verifyTranscriptRefs` 同款核验（越界钳制、匹配不上清空 text）；阅读层 pull-quote、PDF 金句节、markdown/Obsidian 金句小节；坏项整条丢弃而非弄炸整份笔记（宁缺勿编）。
- **一句话总结**（B3）：`Note.tldr`（预览价值，宁空勿编）+ prompt 9.12；六处投影同步（详/标准视图首块、markdown、Obsidian、PDF 封面）；Anki 明确不出卡。
- **视觉能力知识表**（A1）：`shared/model-vision.ts`——已知无视觉模型（deepseek-chat 等，**只收核实过的知识**）生成时**不发图**（省 token + 省一次 unsupported_visual 静默重发的整段耗时），表外型号保守发图；ProviderPanel 预设标注与「无视觉」警告徽标；返回值新增 `visionCapable`。
- **课时封面**（A2）：migration 012 `lessons.cover_path` + `notes/cover.ts`（data URL → `attachments/<lessonId>/cover.jpg`，best-effort 不弄坏导入）+ `notes:cover` 通道；笔记 masthead 封面 banner，无封面取 60 秒后第一帧（越过 0s 标题页）。
- **图集近重复折叠**（A6）：`shared/notes/evidence-groups.ts` 按感知哈希折组（无哈希不折），图集以「代表帧 + N 张近重复」呈现；manifest 增加可选 `hash`。
- **只读取证探针**（批0）：`scripts/note-visual-audit.ts`——真实库只读量化配图率/evidence 引用数/at 越界/绑定模型。
- **B 站原片时间戳跳转**（批 D）：新通道 `lessons:openSource(lessonId, at)` ——渲染层只传课时 ID 与秒数，URL 由 main 侧常量基准 + 库内 bvid 拼出并经 `shell.openExternal` 打开（红线不破：不接受渲染层传入的 URL）；BV 号过正则才拼、秒数净化、多 P 带 `p=` 参数；时间线卡头「原片」小钮 + 两处放大对话框「跳到原片」（仅 B 站源渲染，SEU 源不给会失败的入口）。note-craft SKILL §12 的「时间戳跳转不做」按源收窄为「仅 SEU 源不做」。

### Changed

- **时间线配图从「90 秒筛子」改为跨条目贪心一对一分配**（A5）：`allocateTimelineImages`/`allocateTimelineImagesLazy`（屏幕端与 PDF 同口径，容差 = clamp(2×帧距中位数, 120s, 600s)，超限诚实纯文字卡）；相邻画面工具条显示帧自身时间。
- **时间戳越界钳制**（B4）：`clampNoteTimes` 把 timeline/transcriptRefs 超转写范围的 at 钳到上界并计数（`clampedTimes` 进重生成 toast）——保内容修位置，不装作时间是准的。真实库实测：某 B 站笔记 5/18 条时间线 at 超出视频本体最多 62 分钟。
- **帧库增密与预算解耦**（A4）：抽帧 10s → 20s（74 分钟课 ≈ 222 帧约 7MB）+ 去重后按时间桶补底（口播段不再整段零素材）；**发送预算仍 ≤20 张**。`dedupeKeyframes` 新增可选 `coverageBuckets`（默认不传 = 旧行为逐字节不变）。
- **断供可见化**（A3）：`visualAssets {keyframes,ppt}` 进返回值；重生成 toast 明示「本课时未取得画面素材（视频流可能被平台拦截，重试导入可能恢复）」——与 A1 的「模型看不见」区分成两种原因两句话；图集空态从一行灰字改为原因 + 出路。
- **体检补画面覆盖率指标**（B6）：渲染层用同一分配函数算后传入 `noteHealth` 第四参数；**只报 info**——无图可能是风控合法态，warn 会触发多模态返修烧钱，但用户必须看见。
- **阅读面**（C1/C3/C4）：封面区（章节 chips + 阅读时长）；sticky 目录条（章节 + 概念锚点，滚动高亮）；时间线卡片图文并排（按条目奇偶左右交替），无图卡首条摘引升级 hero 大引文。
- **prompt_version 2 → 5**（B3/B1/B2 各 +1），存量升级入口据此覆盖旧工艺笔记。

### Fixed

- **mimo 视觉能力事实订正**（2026-09-20，Andiii 核实）：上一轮 A1 把 `mimo-v2.5` 写进「已知无视觉」表依据是假说而非核实——错分类的后果正是纪律警告的一侧（对看得见图的模型不发图 = 白丢画面 + 向用户出示错误 toast）。整条撤下回到「表外未知 = 保守发图」；知识表现在只收核实过的知识。
- **投影层容忍部分形状**（2026-09-20）：views/NoteViewer/NoteBlocks/PrintHandout 8 处直取 `note.chapters/quotes` 在新字段缺失的原始对象上抛 TypeError 崩渲染（与 markdown/obsidian/health 同源纪律对齐）+ 回归测试 1 条；连带洗净两条长期误归因并行会话的 app-shell 红（干净 HEAD 对照实测证伪）。
- **实拍回购四处修正**（2026-09-20，真实库全量走查 + 种子副本库特写）：目录条横跨 860 轴改限 640；兜底封面帧改取 60 秒后第一帧；暗色章节 chips 对比度 4.15:1 改用次级文本色（实测 7.1:1）；图列 `minmax(140,200)` 改 `1fr auto` 消除 32px 右隙。**被证伪的两条「缺陷」**（旧构建工件，computed style 平反）：TOC 概念缺失（7/7 实全在）、缩略图高度异常（168×96 实为正确）。

### 真机验收（2026-09-20，投诉课时真实重新生成）

在真实库副本 + 安装版 userData 缝（DPAPI）上跑通真实重新生成（《数据结构基本认知》74 分钟，mimo-v2.5，459s，18 张关键帧全部发出）：

- **金句是讲者原话**：3/3 逐字命中（产品核验器 quotesVerified 3/3 + 独立归一化复核），时间戳误差 ≤2s。
- **TL;DR 像人写的**：78 字、具体结论（课程背景/数据结构定义/C 语言复习重点），无空话。
- **toast 口径正确**：visionCapable=true（mimo 是多模态，不再误报「无视觉能力」）+ 18 帧（不出现「未取得画面素材」）；clampedTimes=0（新模型无时间外推，旧笔记 5 条假时间戳问题未复现）。
- **章节超约**：产出 10 章（prompt 9.13 要求 3-8），且章与时间线条目一一对应、分组退化——切分内容合理但条数未遵守，记入下一轮 prompt 收紧候选。
- **evidence 引用仍为 0**（18 张图确实到达模型）：「MiMo 引用遵循度弱」由假说变实证——图文并茂的最后一关是 prompt 侧，记入下一轮第一候选。
- 贪心分配器在该旧帧库上 7/10 条时间线配到画面（旧工艺 5/18）；transcriptHitRate 65/65=100%、droppedRefs=0、体检 good/0 warn。截图留 `.tmp-accept-shots/`。

### 下一轮：prompt 攻坚（2026-09-20，两次真实 A/B 后定稿）

真实验收实证（18 张图到达模型仍 0 引用、章节 10 章超约）驱动的 prompt 收紧，**prompt_version 5 → 6**：

- **Changed**：形状规则 2「timeline 每条都应引用与其画面内容对应的证据（宁可留空也不得编造）」；新增 **9.15 evidence 合法 few-shot**（真 ID 形态教「原样复制」图片前的证据ID——ref 逐字节一致；写成画面描述等于编造、会被归一层整条丢弃并计数）；9.13 收紧为「3-8 章（长视频取 6-8），每章覆盖多条时间线条目、不得一一对应」。
- **真实 A/B 数据**（同课 74min、mimo-v2.5、18 帧全发）：evidence 命中 **0/0 → 17/17**（引用帧 17/18）、章节 10→6、timeline 10→26 条（覆盖全程）；代价：18/26 条 detail 不足 60 字（体检 fair/1warn 如实呈现）、金句 3→1、摘引 65→34。第二版曾试加「不要为配图拆条」句，A/B 实证其把引用打回 0/0，已整句回退。

### A3-①②（2026-09-20，视觉方案遗留工程项）

- **412 风控重试阶梯**（A3-①）：playurl 遇 412 不再单发即弃——qn 32 → 32（间隔 2s）→ 16（降级，间隔 3s），dm_img 参数每次随机重建+新时间戳，间隔重试即新参数组合；只重试 412、退避可被任务取消打断、阶梯耗尽仍如实抛 risk_control 走合法无帧降级。
- **字幕快路径免下载抽帧**（A3-②）：有字幕的 B 站课时不再「为抽帧而下整片」（74 分钟课 3-8 分钟）——ffmpeg 直读流 URL 抽帧（浏览器 Referer+UA 头）；失败即回落整片下载旧路径（回退保底）；快路径产物丢失如实记 skipped 不假装有画面。

### 测试与门禁

本线工作期间测试 **1119 → 1277**（124 文件，含 CI 时序加固两条）；smoke **34/34**（含批 D 新通道探针）；lint/typecheck 零错误；真实库回购截图留 `.ui-shots-seeded/`（gitignored）。**真机验收实证**（同课 74min、mimo-v2.5、18 帧全发）：金句 3/3 讲者原话逐字、TL;DR 78 字、evidence 命中 0/0 → 17/17、章节 10 → 6。

## [0.7.7] — 2026-09-20 · 全面审查整改收编（批1–批8；未单独发布，由 [0.7.8] 一并收编）

本版本收编审查整改计划（`docs/plans/2026-09-19-audit-remediation-plan.md`）全部八批（提交 `7501248…b80654d`）：

1. **安全·调用方与导航边界**（批1，`7501248`+`4354595`，1068→1081）
2. **安全·入盘路径与脱敏**（批2，`3ab1ba8`，→1090）
3. **性能·哈希缩略图**（批3，`ccba335`+`85224a6`，→1115）
4. **性能·渲染 memo/搜索分块 + busy 约定 + a11y**（批4，`69dd7fd`+`54b6607`+`16aca13`，→1125 区间）
5. **健壮性收口**（批5，`96fa918`+`e03f3af`，→+15）
6. **数据层 GC/备份/删除口径**（批6，`ae85799`+`9643195`+`c63b9a5`，→1234）
7. **CI·smoke 独立工作流**（批7，`1f96f06`+`7e8b1dd`）
8. **收尾·拆域/token/死基建/文档**（批8，`9d25613`+`4b67390`+`b80654d`+收编提交，→1150）

**测试 1068 → 1150（+82）**，smoke 33/33，CI 见各提交。**未打 tag**（与 0.7.6 走查节奏一致，tag 等 Andiii）。

### Security
- **IPC 调用方收窄为应用自身 renderer**（批1，D1）：`assertAppSender` 从「同目录前缀」改为**精确 URL 比对**（启动时算出的 renderer index.html URL）——同目录任意文件的注入面关闭，学校平台页（导航后 frame URL 变学校域）自然被拒。导航守卫补 redirect/frame 事件；登录窗 trace/pollTimer 退订改 `onBeforeRequest(null)` 并补 closed 回归（修复轮 `4354595`）。
- **入盘路径与脱敏**（批2）：id 入盘校验（拒 UNC/路径穿越）；脱敏按 key 形态；缓存目录拒 UNC；Anki 公式列前置 `'` 中和。

### Added
- **资料库备份导出**（批6，D4 裁决「实现备份入口」）：设置页「资料库与缓存位置」区新增「备份资料库…」按钮——系统保存对话框选路径，`db.backup()`（better-sqlite3 内置 WAL 一致快照 API，与资料库迁移同一原语）把 app.db 另存一份，完成后 toast 带「打开所在文件夹」。**只含数据库文件**（笔记/转写/任务记录），关键帧与 PPT 等附件不在内；备份期间按钮禁用并显示「备份中…」，目标不可写时给出「备份失败：…」人话错误。备份落 `${filePath}.tmp`、成功才 renameSync 落位——失败只清自己的 `.tmp`，**用户预存在目标路径上的文件原样保留**；拒绝把备份存进正在使用的活库自身。新增 IPC 通道 `settings:exportLibraryBackup`（preload/bridge 已登记，smoke 桥面清单同步）。
- **smoke 独立 CI 工作流**（批7，D6）：push 到 master 全量跑；PR 按契约路径过滤（`src/shared/bridge.ts`、`src/preload/**`、`src/main/ipc.ts`、`src/main/index.ts`）——契约路径是历史上桥面事故的全部落点。

### Changed
- **关键帧/PPT 哈希走 64px 缩略图**（批3，D3）：一次 ffmpeg spawn 双输出，pHash 只喂缩略图——真实库 42 帧全分辨率 decode+hash **1631.8ms → 10.9ms（-99.3%）**，生成阶段主进程不再冻结；零新依赖、8x8 网格语义不变（保真门实测汉明距离 ≤1/64，重复帧仍判重、不同帧仍判轻）。缩略图命名 `thumbPathFor()` 单一事实源，哈希用完即删，db schema 未动。
- **渲染 memo/搜索分块 + busy 约定 + a11y**（批4）：笔记渲染 memo 化 + 附件版本批量 bump；搜索态列表分块（≥150 门命中只渲染 150 行）+「显示更多」；B站登录标签 in-flight；任务行防连点；tabpanel/aria-label 补全。
- **useAppState 拆域**（批8，D5）：notes 域与 tasks 域的状态与回调抽出为 `src/renderer/hooks/use-notes-domain.tsx` 与 `use-tasks-domain.ts`（范式同 use-config-domain），App.tsx 2616→1803 行、useAppState 1669→946 行；纯搬移不改行为，既有组件测试零修改当回归。
- **Tailwind 死基建清理**（批8，D7）：31 个组件零使用、零 `@apply`——移除 `tailwindcss` 与 `@tailwindcss/vite` devDeps、vite 插件与 app.css 两行 import（YAGNI）。
- **padding 刻度基线**（批8）：`tests/style-scale.test.ts` 新增 allowlist（KNOWN_PADDING_VIOLATIONS，46 个存量值逐条注明归属）**只减不增**——新增野值或该删不删都会红；配套 `scripts/style-padding-baseline.mjs` 重新生成清单。SKILL §1 纪律段同步为真实口径。

### Fixed
- **健壮性收口**（批5）：进程级异常兜底；polish/regenerate 竞态；ASR 可取消；进度回调不再卡死任务行；失败场景（ENOSPC/harvest/stageOutput 等）给出人话解释。
- **删课回收磁盘附件**：`school:removeCourse` 在库行级联删除成功后，同步删除该课程每个课时的附件目录（关键帧/PPT/封面）——此前删课只删库行，磁盘附件成为无界增长的漏口；删除失败不阻塞返回，孤儿目录由启动清扫 `cleanOrphanAttachmentDirs` 兜底——判据 = DB 无 `lessons` 行且目录 mtime > 24h，在跑/排队任务的课时排除（修复轮 1 把「24h sweep 兜底」从注释变成真代码：此前 `cleanStaleCache` 只扫任务缓存目录，从不扫附件目录）。
- **删除保护只挡活任务**（D8 推荐侧）：删课不再被「有过任务记录」一律挡死——只挡在跑/排队中的任务，或磁盘上仍留着任务缓存（可续跑产物）的行；failed/cancelled 且无缓存的行是终态垃圾，误加课程终于删得掉。
- **重跑抽取防孤儿**：抽取阶段写入附件目录（keyframes/PPT）前先整体清空目标目录再写（修复轮 1 补上配套的 `DELETE FROM keyframes/ppt_pages WHERE lesson_id=?`——只清盘不清行会让重跑帧数变少后在 DB 留下指向已删文件的悬空 ref，进 `loadSummarizeInputs` 的 `allRefs`/`visualAssets` 并让 Obsidian 导出的 `copyFileSync` 抛错）——同一任务重跑且本次保留帧变少时，上一次多出的帧（含缩略图）不再作为无主文件永远留在库里。
- **口径修正**：README/CHANGELOG 中「迁移前自动备份」与实现不符的说法已改为现实口径——迁移失败回滚、无 .bak 快照，备份是独立入口。
- **终审修复波**（0.7.7 未打 tag 内收编）：① `createMainWindow`/`restoreMainWindow` 两处窗口加载入口补 `!app.isPackaged` 门——安装版 + 本机残留 `ELECTRON_RENDERER_URL` 曾会让窗口加载远程 UI，`assertAppSender`（packaged 时已不放行 dev 前缀）随之拒掉一切 IPC = 应用自我锁死，登录/收割返回时更会把窗口从应用 UI 导航去远程页；判定抽成 `nav-guard.ts` 的 `loadMainRenderer`，三个使用方同一份口径，各补 packaged 钉住测试。② 设置页「备份资料库…」按钮旁补用户可见口径（「仅备份数据库文件（课程/任务/笔记记录）；关键帧与 PPT 等附件不在内，暂不支持从备份还原」）——此前只活在代码注释里。③ `assertSafeId` 报错文案全中文（课程/课时/任务 ID）。④ `notes:revealFile` 改为 reveal 成功后才消费一次性放行（先 delete 会让 reveal 失败的重试落到误导文案）。⑤ 删课拦截文案区分「在跑/排队中」与「已终态但缓存未清理」两种情况。⑥ B 站下载失败复用 `describeDownloadError`——ENOSPC 人话化与 SEU 分支同口径。⑦ `cleanupThumbnails` 移 `finally`——转写缺失/损坏早退路径不再漏删 `thumb-*`。⑧ smoke 工作流 paths 补 `package.json`/`package-lock.json` 并加 `workflow_dispatch`。⑨ 删除纯 `@theme inline` 死块 `app.css` 及其 import。
- **测试计数订正**：此前 README/CHANGELOG/PROGRESS 写的 1241 例/120 文件把并行会话 5 个未提交测试文件的 91 条计进了本分支账。按干净 HEAD worktree（`git worktree add .tmp-cleancheck HEAD` + `node_modules` junction + 全量 vitest）实测订正：0.7.7 收尾（`d76be50`）为 **1150 例/115 文件**；本修复波另有 +10 例/+1 文件的钉住测试，落地后 **1160/116**。
## [0.7.6] — 2026-09-18 · 笔记总结质量攻坚（六批）+ 排版系统化整改（八批）+ 笔记库检索

本版本覆盖 0.7.5 之后的三批工作（0.7.6 自 2026-09-17 起一直是测试构建、未打 tag）：

1. **笔记总结质量攻坚**（方案 `docs/plans/2026-09-17-note-quality-upgrade.md`，Andiii「都按照你推荐的去做吧」→ D1-D8 全推荐侧）：六批 + 两处收口，提交 `966d25d…6a2d7bd`。
2. **排版系统化整改**（方案 `docs/plans/2026-09-18-typography-layout-overhaul.md`，Andiii「按计划一步步执行」→ D1-D11 全推荐侧；D12 判定的批9 讲义换皮延后）：十批，提交 `156f05c…0621977`。
3. **笔记库可达性与检索**（方案 `docs/plans/2026-09-18-note-library-reachability.md`，Andiii「先 C 然后 A」→ D1-D7 全推荐侧）：四批，提交 `f5933ab…67d92ca`。

**测试 898 → 1068（+170）**，smoke 32/32，CI 见各提交。新增工艺规范 `docs/skills/ui-layout/SKILL.md`。**状态：装机走查前**（走查清单见 PROGRESS）。

### Added
- **笔记库可达性与检索（方案 docs/plans/2026-09-18-note-library-reachability.md）**：
  - **不再静默截断**：`notes:list` / `tasks:list` 从纯数组改为 `{ items, total, limit }`，
    界面标题由数据算出来（「全部笔记（共 153 条 · 这里显示最近 100 条）— 更早的可在
    左侧课程树里按课程打开」），此前硬编码的「最近 200 条 / 最近 50 条」上限改了文案
    不会跟着改、被截断时也从不告诉用户。
  - **笔记库搜索**：按课程 / 教师 / 课时（**只匹配列表里看得见的字段**）在主进程过滤，
    命中分组自动展开，零命中给一行「没有匹配的笔记」且搜索框保留（可清空查询）。
  - **分页「显示更多」**：笔记首屏 100 行、任务首屏 50 行，底部按页加长（沿用 M3-2
    的「分块 + 显式展开」，不做虚拟滚动）。
  - 开发工具：`scripts/ui-probe.mjs` 新增 `--note-search=词`、`--paging`、`--seed-notes=N`
    （往副本库注入合成课时，用来验分页——真实库只有个位数笔记，不造材验不到）。
### Changed
- **排版系统化整改（八批，方案 docs/plans/2026-09-18-typography-layout-overhaul.md）**：整改前 token 层只有色/圆角/阴影/字号/字体，**间距/行高/字距一个都没有**（实测 `gap` 14 种取值、`padding` 约 40 种、`line-height` 11 种、`letter-spacing` 6 种，全是逐处手写），同一角色还有多套实现（卡片 11 种 padding、列表行 6 种、空态 5 种形状）。
  - **建立刻度**：`--space-*` / `--leading-*` / `--tracking*` 三组 token，`gap`/`line-height`/`letter-spacing` 归到刻度（有钉住测试，裸值会红）。
  - **六个共享基元**：分段标签、卡片、列表行、组头、计数药丸、标签族各只有一处定义。
  - **首启与空库**：引导按钮此前被压成竖排字条（实测 62×115）→ 220×37 单行整宽；零课程时主区不再说「从左侧课程树点击一个课时」；升级旧笔记弹窗的列表不再顶出弹窗外框（+21px → −21px）。
  - **阅读排版**：正文列 680px@14px → **640px@15px**（实测行长 48.3 → 42.7 全角字/行）；题头与正文同轴（此前同屏两个右缘差 180px）；超长标题降一档；markdown 标题补三档；段距统一。
  - **窄窗**：首次引入宽度断点（1180 / 1024），共享 `Dialog` 补高度钳制（86vh）与唯一滚动区。
  - **一致性**：课程三键顺序、展开/收起顺序、工具行分组、按钮不折行、弹层按钮行、时间与时长口径（`formatTime` 不再输出 `01:60`；任务历史补时间列）。
  - **暗色**：学科墨水升为主题 token（此前对暗面只有 2.16-3.47:1，几乎看不见 → 5.18-6.69:1）；遮罩收成 `--scrim`；正文行距暗色下加大一档。
  - 新增工艺规范 `docs/skills/ui-layout/SKILL.md`（刻度表 / 基元 / 断点 / 主题 / 一致性约定）。测试 1025 → 1059。

### Added
- **公式排版**：笔记与 PDF 讲义里的 LaTeX 公式用 KaTeX 渲染（`$...$` 行内 / `$$...$$` 独立成行）。形状规约给出例外：`kind="formula"` 的 content 必须用 LaTeX 书写——否则渲染器渲染的语法模型永远不会写。讲义里公式仍是**矢量文本**（实测内嵌 KaTeX 字体子集，非图片）。
- **概念带例子**：`Concept.example`（可选字段，旧笔记零迁移）——概念定义下方新增「例」行，Anki 卡背面与 Obsidian SR 卡一并带上（`::` 单行语法，例子并进同一行）。
- **导图「关系模式」**：把 `conceptLinks` 当主结构画成概念关系图（同一视图内的第二种呈现，不新增第六视图）。边不受 ≤5 条限制，确定性布局（无迭代/无随机/无 d3），端点裁剪到盒边界。无关系边时不显示切换按钮。
- **导图 PNG 导出**：光栅化在渲染层用 canvas 完成（SVG 是纯文本，可直接产），主进程零新依赖；main 侧校验 PNG 魔数后落盘。默认 2×、先铺纸白底。
- **跨课时概念关联的命题审计**：`conceptLinks` 的 label 必须是关系词（读得成「A ——关系—— B」的可判定命题），名词填充报 warn 并附样本——收口 PROGRESS 记的「label 偏噪声」。
- **归一化丢弃计数可见**：`parseNoteWithDiagnostics` 回报 quiz/conceptLinks/terms 等各被归一层丢了几项，生成结果里显示——此前「模型没写」与「写了但被拦下」不可分。
- **转写锚核验**：生成后逐条核对 `refs`（引文能否在转写里找到、时间是否越界、时间线 ref 时间是否落在条目邻域），核对不上的**降级而非留假**；新增「摘引可核验 N/M」指标与体检项。

### Changed
- **转写带时间锚喂入**：`segments_json` 里一直存着 `{at,text}`，但 summarize/polish/qa 三处都只取 text、把时间整个丢掉——而 prompt 却要求模型输出整数秒 `at` 与「忠实摘引」。这是「引用遵循度弱」的真正根因。现在按 `[mm:ss]` 喂入（B站逐句字幕按 30s 窗合流，避免每课多出约一万字符）。
- **图片选取改为 PPT×关键帧融合**：「PPT 优先 + 截断」改为交叉去重（撞图的留 PPT、不撞的全留）+ **用关键帧给 PPT 页反推时间**（`ppt:N` 因此能当带时间的证据；推断值标 `atInferred`、caption 写「约 N 秒」）+ 只发本课时真正用到的 PPT 页（平台 PPT 是 courseId 级，整份 deck 随每节课各存一份）。两边都能降级。
- **生成闭环**：体检发现缺口时**自动返修一次**（不发图，省掉第二次多模态费用；只采纳 warn 数确实下降的稿，否则保留原稿）。无论结果如何都照常出笔记。
- **体检更严**：修掉「概念与时间线全空的笔记仍能评 good」的漏洞（数组为空曾直接跳过检查）；补 prompt 有要求但体检不测的项（detail 字数、quiz 题数、知识树分支/层数/标题长度）。
- **长转写不再只截前 24000 字符**：polish/qa 改为全域抽稀，覆盖整节课的首中尾。
- **代码块**：屏幕端与 PDF 共用 `CodeBlock`，≥3 行显示行号（走 CSS 计数器，**复制出去的代码不带行号**）；PDF 端补上纸白底（此前连 `pre` 底色都没有）。
- **表格**：`looksLikeMarkdown` 补表格判据（只有表格的文本此前会落进纯段落分支把竖线原样印出）；`print.css` 补表格样式（此前一条都没有）。
- **存量升级判定**：默认勾选口径由「warn>0」扩为「warn>0 **或** 工艺版本落后」（migration 011 给 notes 加 `prompt_version`/`schema_version`）——修掉「旧 prompt 生成但侥幸没 warn 的笔记永不被建议升级」。
- 导图：边收集由 O(n²) 改按父路径索引；同列/重叠的关联线由中心直线改为竖走廊正交折线（原直线必然穿过两个节点框）。
- 去 AI 味：prompt 新增 9.11 三条——去路标（禁「值得注意的是/综上所述」这类语音转写里根本不存在的词）、具体优先、不均匀化。

### Fixed
- prompt 9.7 的 few-shot 示例写的是 `ref":"kf:<证据ID>"`，而该形态**过不了它自己的归一层**（`<`/`>` 不在 `[\w.-]` 里）——few-shot 里没有一个合法取值等于没教。已改为合法示例 + 实测失败形态的反例。
- polish 的 prompt 要求「转写同音错词结合画面纠正」，但代码从不发图——设计声明与实现的直接漂移。已补发图（无可用画面时退回纯文本）。
- `noteHealth` 对缺字段的笔记会抛错，导致整个界面崩溃（渲染层的 mock/降级路径会传部分形状的笔记）。已按「容忍部分形状」加守卫。
- 打包：`katex` / `pngjs` 移出 `dependencies`（前者只进渲染层、后者被 Vite 内联进 main，留着会被 electron-builder 整包拷进 asar）。安装包 159,164,519 → 159,569,628 B（**+0.25%**）。

### 验收（真实数据）
- **重生成端到端**（真实库副本 + 真实 MiMo，三课）：体检 weak(3)/weak(4)/fair(2) → **全部 good(0)**；摘引可核验率 **0 条→100% / 4%→100% / 71%→100%**（旧库 SEU 课 26 条 refs 只有 1 条能在转写里找到）；概念例子覆盖率 **0% → 100%**；B站课出现 `repaired: true`（返修环真的触发过）。
- **PDF 矢量**：内嵌 `KaTeX_Main-Regular` 等字体子集 → 公式确为矢量文本。
- **课程级导图**：副本上真实导入第二个分P后聚合 **2 课时 / 68 节点**，跨课时合并成立。**过目发现**：导图打开时不自适应视口（两课时实测 938×1420 而视口高 525，竖直只显示约 37%，`重置视图` 亦为 1:1）——既有行为，待裁决是否加「适应窗口」。


## [0.7.5] — 2026-09-14 · 侧栏/笔记库观感修正 + 课程全屏浏览 + 安装包体积精简 48.3%

方案 docs/plans/2026-09-13-sidebar-course-browser-ux.md（Andiii 批准「都按推荐的来」，D1-D9 全推荐侧），六批 + 一处批3修正，测试 866 → 898（+32），smoke 32/32，提交 8b882a5…48a2de7：

### 新增
- **课程全屏浏览**（侧栏「全部课程」行尾按钮或 Ctrl+K）：近全屏网格一屏扫完本地目录，卡片显示教师·讲次·教室·学期——同名课（如 212 个「学位英语」教学班）靠这些字段区分；搜索 + 学期/来源/状态筛选 + 排序；点卡片展开课时、点课时直接选中并回到任务页；星标/课程导图/抓取课时目录/删除与侧栏同款。侧栏搜索与浏览页共用同一搜索口径，并新增教室/讲次/课程号匹配。

### 修复（用户可感知）
- **侧栏折叠按钮不再独占一行**：并入「课程」标题行末（省 34px 垂直空间）；刷新中的页数进度移到下方说明行，按钮文字定长不再把头部撑爆。
- **侧栏统计不再自相矛盾**：「已加载 0 门 / 全校约 500 门」改为「本地已收录 N 门 · 本次刷新 N 门 · 平台列表约 N 门」三个口径分清（本地目录跨多次刷新累积，与单次刷新产出不是一回事）；刷新返回空列表时如实提示可重新登录。
- **笔记库「导出 Obsidian」对齐**：与「升级旧笔记」组成右对齐按钮簇，跨分组左右边缘逐一对齐（此前按钮位置随课程名长度漂移近 200px）。
- **笔记/追问页不再「说没有却有列表」**：已有笔记/追问时不再渲染「尚无笔记」「从一条追问开始」大空态卡（此前横幅下面就列着笔记），改为一行引导。
- **笔记工具栏主按钮归位**：「导出 PDF 讲义」钉到行尾，换行后的第二行不再右侧留白 126px。
- **B站课程头像不再是一个括号**：头像跳过先导标点取首个字母/数字（如「（中英字幕完结）…」显示「中」）。
- **设置页账号徽标与顶栏一致**：补状态圆点。
- **任务失败原因读得全**：放宽到两行显示，悬停提示改为人话全文（原始报错仍在「反馈这个错误」诊断里）。

### 安装包体积精简 -48.3%（2026-09-14）

307.7 MB → **159.2 MB**（实测 `release/Flash Summary Setup 0.7.5.exe` = 159,164,522 B），方案 docs/plans/2026-09-14-package-size-slimming.md。**零功能删减、零业务逻辑改动**。

- **根因**：`electron-builder` 把 production dependencies **整包**拷进 `app.asar.unpacked`——`ffprobe-static` 带了 6 个平台二进制（未压缩 335 MB，本项目 Windows-only）、`ffmpeg-static/ffmpeg.exe` 与 `resources/ffmpeg/ffmpeg.exe` 是**同一份文件的第二份拷贝**（79 MB），两者应用运行时一个字节都不会读。
- 四处改动：
  1. 只用于构建的包移出 `dependencies`：`zod`/`qrcode`/`preact`/`lucide-preact`（已被 bundle 内联）、`ffmpeg-static`/`ffprobe-static`（运行时二进制由 `extraResources` 提供）。依赖收集从 11 个包降到 3 个。
  2. `build.files` 排除 `better-sqlite3` 的 SQLite C 源码（`deps/`、`src/`、`build/`）与 7 个非 win32-x64 平台 prebuild（`app.asar.unpacked` 26.8 MB → 2.0 MB）。
  3. `electronLanguages: ["zh-CN", "en-US"]`，去掉 53 个用不到的语言包（48.4 MB → 1.14 MB）。
  4. renderer 新增 Vite 插件剥离 `@fontsource` 的 legacy `.woff` url：Chromium 永远只用 woff2，但 Vite 会把 CSS 里每个 `url()` 都 emit 成文件（500 个 woff → 0，`assets` 38 MB → 21 MB）。
- **踩坑记录（防复发）**：`build.files` 里的负向模式对 node_modules 生效，但路径基准是**应用目录**而非包目录（`filter.js` 的 `getRelativePath()` 优先取 `NodeModuleCopyHelper` 挂上的 `stat.moduleFullFilePath`）。所以 `!node_modules/better-sqlite3/deps/**` 有效、而看似更"局部"的 `!deps/**` 完全无效。另外：`build.files` 里**一个 `!` 模式都没有时过滤器为 `null`**，production dependencies 被原样整包拷贝——这正是 451 MB 死重量的来源。
- **新增打包机约束**：`ffmpeg-static`/`ffprobe-static` 现在在 `devDependencies`，而 `extraResources` 仍从 `node_modules/` 取源文件，因此**打包机必须安装 devDependencies**（`npm ci --omit=dev` 之后跑 `npm run dist` 会在 `extraResources` 阶段失败；CI 用 `npm ci`，不受影响）。已记入方案文档 §6。
- **验证**：四门禁 `lint`/`typecheck`/**898 / 898 测试**/`build` 全过；`verify-asar` 601 文件 sha256 一致；`smoke` 32/32；**打包产物冒烟 32/32**（用 `release/win-unpacked/Flash Summary.exe` 跑同一套冒烟，覆盖安装版从 `app.asar.unpacked` 加载 better-sqlite3 的路径——`app.db created` + 10 条迁移全过）；**打包后媒体二进制实跑**（`ffmpeg.exe`/`ffprobe.exe` 版本查询、16kHz 单声道生成、`ffprobe -select_streams a`＝`hasAudioStream` 路径、`-vn -ar 16000 -f wav`＝ASR 抽取路径、`-c copy`＝remux 路径）全部通过。

## [0.7.4] — 测试构建（2026-09-12，未打 tag）· 健康巡查与体验优化

全库巡查（渲染层/main/文档三条独立线 + 逐条读码核实）后分 9 批落地的修复，测试 848 → 866（+18），提交 758c8cd…：

### 修复（用户可感知）
- **B站扫码登录不再被任务进度「饿死」**：导入对话框的登录轮询 effect 此前没有依赖数组，任务进行中界面高频重渲染会让 2 秒轮询永远到不了触发点，扫码后一直停在「等待扫码…」。
- **合并 toast 会自动消失了**：同一句提示重复触发会合并成一条（×N 计数），但合并后的成功/信息提示因定时器指向了被丢弃的 id 而永不自动消失；现在每次重复都会重置生命周期。
- **「抓取课时目录」失败立即可见**：此前校验失败被静默吞掉，只看到一条 3.5 秒的「请稍候」；现在发起即显示进行中徽标、失败当场 toast、进行中不可重复点击。
- **导图弹层不再印出字面 `**`**：关联概念定义与详细视图一致地走 InlineText 渲染。
- **导出防连点**：Markdown/Obsidian/Anki/SVG/整课导出在导出进行中一律禁用（此前双击会叠出两个系统保存对话框）；课程导图聚合期间按钮显示「正在聚合…」；B站对话框解析/导入按约定显示「解析中…/导入中…」。
- **本地课程树读取失败不再静默**：侧栏不再无提示地停在「暂无课程」。
- **模态键盘行为补齐**：Dialog/B站导入/课程导图三处模态 Tab 循环且关闭后焦点归还（焦点陷阱 hook）；LessonChip 课时菜单支持 Esc 与方向键；「我的学习」分组折叠头可键盘操作。
- **侧栏可折叠**（遗留清单⑫）：收起为窄条，窄窗口不再被常驻挤占 304px；选择随 UI 快照在导航往返中保持。

### 修复（main 进程与安全）
- `school:logout` 失败也返回标准错误信封（最后一个可能向渲染层泄漏裸异常的 handler）；`settings:openPath` 失败不再吞掉并给出可读错误；`tasks:delete` 对任务 ID 加格式白名单后再拼删除路径；窗口重建时 IPC 重复注册不再可能（activate 分支）；两处竞速/弹窗 promise 的迟到 rejection 兜住；日志脱敏名单补 `access_token`/`refresh_token`/`password`（纵深）。

### 文档
- README 架构图 IPC 通道数 42 → 58（v0.5.0 时代口径），测试数同步；.gitignore 补两个临时产物目录。

## [0.7.3] — 测试构建（2026-09-11，未打 tag）· 合规与使用声明 + 测试期反馈通道

测试 769 → 835（+66），smoke 28 → 32。方案：docs/plans/2026-09-11-compliance-disclosure-plan.md（用户裁决「都按推荐」：D1=A 阻断闸门 / D2=B 标题 / D3=B 首次+可勾不再提示 / D4=A **不改** appId·包名 / D5=A 只补许可声明不换 LGPL / D6=A 覆盖全部导出出口 / D7=**全方案用户可见文本不提跨境·出境** / D8=二维码用成品图 / D9=A 加打开按钮）。提交 923a466…（批1-7）。

这一批做的是**声明层**：来自「软件涉及校园账号登录与录播下载，需要如实告知用户并规避风险」。声明层此前**完全空白**——无首启同意、无「关于」页、导出无版权提示；同时 spec §9 与 README 从立项起就写着「导出时会有提示」，**该提示从未实现**。

### 批1 文档与事实基线（零代码，923a466）

- **新增 `DISCLAIMER.md`**：九条全文，作为应用内所有声明文本的**唯一来源**（非官方无隶属 / 仅个人学习 / 账号与凭据风险 / 第三方模型服务的**数据流向** / 版权与人格权 / 技术边界 / 数据处理与清理 / 可用性与 AS IS / 责任限制）
- **新增 `THIRD-PARTY-NOTICES.md` + `LICENSES/`（13 份全文）**：内置 ffmpeg 实锤为 **GPL-3.0-or-later**（6.1.1 gyan.dev essentials 构建，`--enable-gpl --enable-version3` 静态链接 x264/x265），随附完整 GPL 全文、完整构建配置、上游源码获取途径（GPL §6 书面要约），并说明「独立子进程调用属聚合分发、本仓 MIT 不被传染」；其余运行时依赖逐一列明并附许可文本
- **README 漂移修正**：测试数 221/525/639 → 769（79 文件）、smoke 19 → 28、「MVP 不做」清单移除**已交付**的 B 站与 PDF 导出并补 Obsidian/Anki；「视频直链」条改为如实描述（原「随缓存清理删除」不准确）；新增「⚖️ 合规与使用声明」章节
- **spec §9 增补「User-facing disclosure layer」子节**；**AGENTS.md 新增「声明层纪律」**（唯一文本源与版本号一致 / spec 先行 / 只写能核对的事实 / 新增运行时依赖必须同步 notices 与 LICENSES）与安全红线补「打开外部网址只能经 main 侧固定常量」

### 批2 首启「使用须知与免责声明」闸门（8b4fc65）

- 未同意**不渲染主界面**；`settings:acceptDisclaimer` **不接参数**（版本取自 main 自己的常量，渲染层无法为没展示过的文本背书）；写库记**文本版本**，改版后下次启动重新提示；不同意＝真实退出（`window.close()` 走既有关闭链）
- `Dialog` 增两个可选 prop：`persistent`（Esc 关不掉）与 `cancelLabel`（「退出应用」而非「取消」）；persistent 时取消键**不 autoFocus**、焦点落在确认键，避免回车误退
- 设置读取失败时给出如实错误 + 重试，**不静默放行**；同意写入失败也不放行（否则下次启动又弹且无从解释）

### 批3 设置页「关于与声明」面板（39be24c）

- 版本 + 使用须知文本版本 / 非官方声明 / 数据流向 / 「查看使用须知全文」/「第三方许可」
- 两份全文取法不同且有理由：使用须知走 `MdLite` 渲染（该文件无表格）；第三方许可走 `<pre>` 原文（其核心是表格，且许可声明本该让人看到与随包文件逐字一致的原文）。两者都只输出 JSX、不碰 innerHTML
- `legal-text.ts` 用 `?raw` 在**构建期**内联两份文档：开发版与安装版拿到的一定是同一份文本，没有 resourcesPath / asar 分叉

### 批4 导出前版权提醒（8b02d32）

- **兑现 spec §9 与 README 早就写下的承诺**：七个出口（PDF / Markdown / 剪贴板 / Anki / Obsidian 单课时 / Obsidian 整课 / 导图 SVG）统一过闸；**除用户明确勾过「不再提示」外每次提醒**，勾了才写库
- 原实现改名 `runXxx` 内部实现、公开面只留被守卫的一层——新增导出路径必须在这里包一层，否则绕过提醒

### 批5 场景化说明 + 安装包许可（8a058d9）

- Provider 配置区常驻一行数据流向说明（发什么 / 发给谁 / 留存以谁为准 / 无开发者服务器）；账号风险同一常量源用在两个会话徽标 title、设置页账号块与 B 站导入对话框
- `extraResources` 把 `DISCLAIMER.md` / `THIRD-PARTY-NOTICES.md` / `LICENSES/` 装进 `resources/legal/`；NSIS 挂上许可页（`build/installer-license.txt`，七节），生成的 NSIS 脚本经 `release/builder-debug.yml` 确证 `MUI_PAGE_LICENSE` 已指向该文件

### 批6 测试期问题反馈通道（c0f38b1）

- 两个落点：设置页常驻二维码区块 + **失败任务行**「反馈这个错误」→ 弹层给出可复制的**已脱敏**诊断文本
- **红线：只给入口、不上报**——应用不向开发者发送任何数据；诊断文本只进用户自己的剪贴板。`feedback:openForm` 无参（地址只在 main 侧，伪造参数被忽略）；诊断出参再过一道 `redact()`
- 二维码用成品图（自带腾讯文档品牌与扫码说明），**尺寸钉在 380px**——原图内二维码约 370px，缩到 220px 只剩约 110px 就扫不动

### 批7 签名直链保留面收口（3888734）

- 修实现以收紧声明：**取消任务即清除**签名直链交接；失败任务保留的交接设**保留期**（SEU 6h / B 站 100min，直接复用 `resume.ts` 的续跑新鲜度常量，不另立标准），启动清扫 `pruneStaleSignedUrlHandoffs` 删除过期行
- `redact` 名单补 **`DedeUserID`**（此前漏掉的 B 站账号标识）
- `DISCLAIMER.md` 第 7 条随事实收紧，**文本版本 1 → 2**（版本一变下次启动重新提示；有钉住测试强制 `DISCLAIMER.md` 与 `src/shared/disclaimer.ts` 两处一致）
- 顺带修正 B 站方案 §5.9 第 5 条「任务终态清除」的不准确表述

### 走查修出来的两处呈现问题（同日补）

- **两份全文按 markdown 渲染**：原先第三方许可按原文印出来，用户看到的是 `**加粗**`、`| 表 |` 和 `[标签](网址)`——像坏掉的 markdown。给 `md-lite` 补了**表格**支持（纯展示元素，不扩大安全面，顺带让模型偶尔输出的表格在笔记里也不再塌成竖线），并新增 `toReaderMarkdown()`：去掉与弹窗标题重复的文档 H1、去掉开头给维护者看的说明、去掉字面 `---`，链接降级为标签（**有意不给 MdLite 加链接渲染**：CSP 是 self，可点链接会把主窗口导航走）。裸网址形式保留——ffmpeg 源码获取途径正是那种写法，是 GPL 合规要件。
- **截图 harness 适配首启闸门**：`ui-shots.mjs` 原本等课程树出现，而闸门现在挡在主界面前面。改成「等外壳或闸门」并先过闸门（主题覆写挪到过闸门之后——同意时重读 settings 会把它冲掉），新增 `--compliance` 一次产出 12 张合规双主题截图。

### 发布前走查又抓到一个：安装器许可页整屏乱码（同日修）

按脚本走发布清单、肉眼看安装器许可页时才发现的——**代码层面查不出来**：`MUI_PAGE_LICENSE` 确实挂上了、`build/installer-license.txt` 也确实在包里，但页面上印出来的是 `娆?瀹屾暣鏁扮悊…`——UTF-8 字节被 NSIS 按安装器语言代码页（CP936）读了，用户看到一屏看不懂的字，**等于没有告知**（许可页存在的全部意义就是告知）。

修法：给 `build/installer-license.txt` 加 **UTF-8 BOM**（NSIS 据此判定文件编码），重打后实拍确认正文正常显示。顺带改掉一处不实表述：原文写「点击『我接受』」，而实际按钮是**「我同意(I)」**。

> 教训与 0.1.1 同源：**「结构上验证过」不等于「用户看到的是对的」**。凡是有渲染面的东西，发布前必须真的看一眼。

> **验收**：双主题截图走查已执行（`node scripts/ui-shots.mjs <dir> --compliance` 出 12 张，明暗各一套）；
> 批7 的过期签名直链清扫已在**真实资料库副本**上验证（5 条交接行 → 0，真库未被改动）。
> 仍需 Andiii 人工确认：首启闸门观感、导出提醒勾选后不再出现、二维码真机扫码、安装器许可页中文可读。

## [0.7.3] — 本版一并交付：笔记内容质量攻坚 + Obsidian 结构化导出（2026-09-08，方案两件已批准执行）

测试 720 → 769（+49），smoke 25 → 28。方案：docs/plans/2026-09-08-note-quality-overhaul.md、docs/plans/2026-09-08-obsidian-export.md（上一版「复习驾驶舱」重方案经用户否决已归档为调研存档）。

### 笔记内容质量攻坚（四批）

- **批1 生成质量规约**：SYSTEM_PROMPT 拆「形状+质量」两段——概念定义 ≥60 字三要素禁循环定义、时间线 detail 禁复读标题必须含具体数字结论、overview ≥150 字 ## 小节、考点具体到「考什么怎么答」且宁空勿编、转写同音错词结合关键帧纠正为正名、evidence 引用 few-shot + 仅关键帧素材时禁 ppt: 引用（收口引用命中 0/8 老问题）、conceptLinks label 关系词白名单；润色 prompt 同步质量下限。+条款钉住测试。
- **批2 转写清洗**：新纯函数 transcript-clean——标点/串尾独立语气词压缩、近空段剔除、相邻段重复去重（长段 bigram 相似度防 B站字幕误杀）；生成/润色/追问三处统一吃清洗后文本，原始转写落库不动。
- **批3 笔记体检**：noteHealth 纯函数（概览/概念/时间线/考点/缺口/自测/证据七维度，诚实空节为 info 级不拉低评级）+ 笔记工具栏「体检：N 项待改进」徽标与 findings 面板，warn 直达重新生成。
- **批4 存量升级**：笔记库课程组「升级旧笔记」——按体检结果默认勾选，逐课复用已落库转写与关键帧零下载重生成，行内显示升级进度；真实库基线已留档（三课时 fair×3），升级后对比待现场验收（需退 Clash TUN）。

### Obsidian 结构化导出（两批）

- **单课时导出**：工具栏「导出 Obsidian」——结构化 Markdown 写入用户仓库 `Flash Summary/<课程>/<课时>.md`：YAML frontmatter（source/course/lesson/lesson_id/origin/bvid/version/created）、概念与知识树 `[[wikilink]]`（同名概念跨课时自动互链）、时间线 HH:MM:SS 引文、缺口转 `- [ ]` 任务列表、自测节生成 Obsidian Spaced Repetition 插件卡片（概念卡 `[[术语]]::定义`、问答题多行 `?` 块、`#flashcards/<课程>/<课时>` 嵌套牌组）；关键帧附件复制进 vault（只带走笔记实际引用的图）。
- **整课导出**：笔记库课程组「导出 Obsidian」——全课时逐个写入 + 自动重建课程 `_概念.md`（同名概念聚合页）与库级 `_index.md`（目录约定文档，agent 与人共读）。
- **幂等**：migration 010 导出清单表——同课时重复导出覆盖更新，课时改名自动清理旧文件，首次导出选择 vault 目录后记忆。

## [0.7.2] — 测试构建（2026-09-08，未打 tag；安装器支持自定义安装路径）

### 安装器

- **安装包支持自定义安装路径**：NSIS 从一键安装（静默装入 `%LOCALAPPDATA%\Programs\Flash Summary`，全程无选择）切换为向导式安装，目录页放开编辑；默认路径与旧版一致，覆盖升级自动预填上次位置。`perMachine`、快捷方式、图标不变，默认按用户级安装无需管理员权限（主动选受保护目录时才弹 UAC）；userData 在 `%APPDATA%` 与安装位置无关，换目录重装不丢登录态与资料库。（docs/plans/2026-09-08-nsis-allow-install-directory.md）

## [0.7.1] — 测试构建（2026-09-08，未打 tag；装机实测整改第二轮 + 笔记反馈润色）

Andiii 装机 0.7.0 实测六问题触发；扫描另发现多项存量缺陷。六批落地，测试 691 → 720（+29）。

### 批1 Toast 修复

- **修 × 关不掉**：`.toast-area` 的 `pointer-events:none` 未在卡片上恢复——整块 toast 对鼠标透明，点击穿透（同根因让 M1-3 起「查看笔记/去任务页」等 toast 动作按钮一直点不动）。
- **同文本合并**：相同错误不再堆叠多条（Fake-IP 预检曾连弹 3 条一模一样的），改为一条 +「×N」计数徽标，并按新近度参与 FIFO 淘汰；error 常驻+手动关闭的语义不变。

### 批2 弹窗

- **修退出确认弹窗顶对齐 +「黑色横栏」**：Dialog 曾渲染在顶栏内部，顶栏毛玻璃（backdrop-filter）把全屏遮罩压扁成 46px 的条带（黑栏=被压扁的遮罩）、居中变顶贴；移出后遮罩恢复全屏、弹窗居中。
- B站导入/课程导图对话框补背景滚动锁（此前打开时背后页面仍可滚动）。

### 批3 笔记页排版对齐

- **三轴归一**：笔记页页头曾破格铺满全窗、空态卡与笔记库被 680px 阅读列收窄（与任务/追问页差 180px）；现在页头/页签栏/空态/笔记库统一 860px 轴，正文保持 680px 阅读列。
- **导图大标题不再突变**：导图破格曾连带大标题铺满全窗（其他视图换行两行）；现在标题区五视图恒定同宽，破格只作用于画布。课程·课时胶囊缩窄至 360px 并提高边框对比。

### 批4 PDF 讲义版式重做

- **修字面 `**`**：九类字段（公式/操作/考点/疑问/自测题问答/概念定义/时间线详情等）此前不做 markdown 解析，模型输出的 `**加粗**` 原样印出；屏幕端同字段一并修复。
- 操作步骤多步文本渲染为有序列表（曾折成一长行）；公式区去等宽字体改浅底块。
- 版式：页边距 12→17.8mm、正文 11pt/1.85 行距、内容宽 165mm 居中、节标题 16pt+留白加倍、每页页眉显示课程·课时。
- 生成侧 prompt 同步收紧：除 overview/methodology 外所有字段要求纯文本。

### 批5 笔记反馈润色（新功能）

- 笔记末尾新增反馈区：勾选不足（篇幅过短/不够细致/缺少例子/重点不突出/冗长啰嗦/术语未解释，可多选）+ 可选补充说明，提交后模型基于原笔记+课程转写做二次润色，产出新版本（五视图/导出全兼容）。
- 守卫：任务运行中拒绝、同课时润色防并发。
- 顺带兑现 F6 漂移项：笔记版本上限 10 剪枝（此前版本无限累积）。

### 批6 打磨

- md 内联标题 h3→h4（不再与页面骨架抢层级）；EmptyState 吸收 WelcomeGuide（删两套重复卡片实现）；错误边界卡新增「复制错误详情/打开日志目录」；测试连接防连点、保存 Provider 部分失败也刷新列表；课时行截断文本加悬浮全名；busy 视觉约定落 AGENTS。



## [0.7.0] — 测试构建（2026-09-07，未打 tag；含品牌改名）

本版本三个主题：**品牌改名 Flash Summary**（窗口标题/托盘/PDF 讲义/安装包名全部用户可见处；`package.json` 内部名与 userData、Documents 资料库目录**特意不动**——改了会丢登录态与 Provider 密钥，见 library/paths.ts 注释）；**应用图标去白边**（原四角白底转透明，洪泛填充+蚀边，重生成六尺寸 ico）；双源并列 UX 整改六批 + B站源接入（下两节）。

### 双源并列与全面 UX 审查整改（2026-09-07 · 方案 2026-09-07-source-parity-ux-overhaul 已批准「全按推荐」，批1-6 落地）

Andiii 实测四问题（双源层级不对等/导图折叠倒三角/导图功能可发现性存疑/重试后进度不可见）触发全面审查：全量 renderer 组件走读 + 真实库 CDP 截图，产出 31 项问题清单（P0×7/P1×14/P2×10），六批落地，测试 646 → 691（+45）。

### 批1 双源并列（信息架构）

- **TopBar 双会话徽标并列**：东大（点击登录/退出确认）与 B站（点击打开导入对话框）同构同级，会话状态常驻可见。
- **B站导入升格一级对话框**：侧栏「导入 B站视频」按钮与「刷新课程」同层；解析→选分P→扫码（180→220px）→导入全程在对话框内完成，每次打开重查会话，账号行常显登录状态+退出登录，Esc/遮罩关闭。
- 首访引导改双路径（登录东大云课堂 / 导入 B站视频并列）；设置页账号块双源管理；手动添加明确「高级：手动添加课程 ID」后备定位。

### 批2 任务可见性

- **全部任务视图渲染进度卡**：重试/排队中的任务在未选课时视图也可见（用户实测实锤的断层）。
- **历史行实时刷新**：进度事件按 state/stage 变化重拉任务列表，修存量 bug——任务失败后历史行仍显示旧活动状态+可点「取消」。
- 进度条 0% 起 indeterminate 往复动画+百分比读数；排队行「启动」按钮解释队列忙碌；TopBar 运行中 pill 可点击跳任务页。

### 批3 导图体验

- **折叠符三角改圆点语言**：折叠=实心圆点（accent）+后代计数胶囊，展开=空心圆环，状态一眼可辨。
- 工具栏分组分隔线（折叠控制 · 视图 · 模式 · 导出）；节点 title 与 aria 广告「双击聚焦此分支」；面包屑常驻（未下钻时显示焦点机制提示）。
- 阅读视图知识树加「全部展开/收起」；课程导图对话框支持 Esc、空课程显示说明性空态。

### 批4 错误反馈

- **error toast 常驻**直至手动关闭（原 6.5s 自动消失，长报错读不完即丢）；全部 toast 可手动关闭；同屏上限 3 条（FIFO）；类型图标（✓/!/ⓘ，色盲兜底）。
- **追问失败内联错误气泡+重试**（原先问题气泡随 toast 消失而蒸发）；busy 时 Enter 不再静默（输入框上方提示）。
- 打开目录按钮检查结果；设置页 providers/settings 加载失败显式错误行+重试。

### 批5 表单与设置细节

- 手动添加：失败保留输入（成功才清空）、busy 态、回车提交、文案「添加课程与课时」。
- 设置页：过期会话改「已于 X 过期」；主题下拉加载期禁用（防「跟随系统→深色」闪变）；资料库占位「加载中…」；迁移完成常驻重启提示条；缓存保存 dirty 检查。
- LessonChip 无兄弟课时时降级为纯文本胶囊（修死端 hover）。

### 批6 笔记阅读细节

- 概念卡时间戳点击定位到时间线对应条目（修死端）；单引文时间戳降级纯标签；图片放大弹窗人类可读标题+单「关闭」+遮罩点击关闭+背景滚动锁。
- 缩略图徽标改通俗文案（引用画面/临近画面）+tooltip；翻面卡展开态提示「再点一次收起」；引文/翻面展开键改内容稳定键（修重新生成后展开态串卡）。
- 笔记库按课程分组可折叠（课程名+条数），v 徽标 title「第 N 次生成」，无效日期回退「—」；追问相对时间统一；打印稿空小节不渲染、自测题答案分离到节末（保留纸面先想后看）。

### B站视频源接入（2026-09-06 · 方案 2026-09-06-bilibili-source-integration 已批准「全按推荐」，M1-M5 六批落地）

第二个视频源：在不动校内平台逻辑的前提下，B站视频与校内课时走同一套六阶段管线、同一份笔记五视图。测试 587 → 639（+52），smoke 22 → 23（B站六通道入桥面断言）。所有 B站 API 均为 2026-09-06 现场实测后接入。

### 数据与客户端（M1/M2）

- **migration 009**：courses/lessons 加 `source` 列（默认 seu，存量零迁移）+ B站元数据（bili_bvid/bili_up_mid/bili_cid/bili_page）；部分唯一索引防同视频/同 cid 重复导入；树查询按 `bili_page` 排序（SQLite NULL 优先，SEU 排序行为不变）。
- **`src/main/bilibili/` 客户端层**：url-parse（BV/URL/b23.tv 短链/av 号明确拒）、WBI 签名（独立向量钉住）、dm_img 风控参数（照 BiliNote 实战形态，过 412）、字幕选轨（人工zh>AI zh>任意zh）、parse 纯函数、client（错误分类含 risk_control/auth_required）。

### 登录与安全（M3）

- **扫码登录**：passport generate/poll 状态机（86101→86090→0），应用内画二维码+1s 节流轮询；成功后 SESSDATA/bili_jct/DedeUserID 经 DPAPI 封存 `bilibili-session/session.bin`（与校内会话文件隔离）；redact 正则补 `sessdata|bili_jct`；`bilibili:login/loginStatus/logout/session` 四通道全部走 sender 校验。

### 管线分叉（M4）

- **字幕优先快路径**：登录后 player API 直拉字幕 → 直插 `transcripts`（provider=`bilibili-subtitle`）→ extracting_audio/transcribing 两阶段旁路，**不下载音频不调 ASR**。
- **ASR 兜底**：无字幕视频下载 DASH 音频流（64kbps）→ 现有 MiMo 分片转写——纯字幕插件（阿哔式）做不到的路径。
- **关键帧**：360P（qn≤32）DASH 视频流下载抽帧后即删；playurl 被风控拒绝（412）时降级为无证据笔记（合法态）而非失败。
- **付费/充电专属视频**（`is_ugc_pay`/`is_upower_exclusive`）在 resolve/import/fetch 三处明确拒绝（合规边界，方案 §5.9）。
- resume 分源新鲜度：B站流地址 120min 失效 → 100min 窗口内断点续传，过期自动回 fetching_course。
- 两条 e2e：字幕快路径（ASR 零调用断言）+ 无字幕 ASR 兜底全链路，均落库出笔记。

### UI（M5）

- 侧栏「**B站视频导入**」面板：解析预览（标题/分P复选，URL 带 ?p=N 时只选该P）→ 未登录时内嵌二维码扫码后自动续跑导入 → 导入后自动按分P建任务排队。
- 课程树 B站课程加「B站」徽标；`bilibili:resolve/import` 六通道入 bridge/preload/smoke 桥面断言。
- summarize 提示词注入来源语境行（B站措辞泛化为「视频/讲者」，SEU 行为零变化）；note-craft SKILL §8 同步。

## [0.6.0] — 2026-09-06

本版本包含两个已完成的迭代：思维导图拓展 Map Expansion 与首页一致性和 Provider 重设计。测试 525 → 587（+62），smoke 22 → 23。

### 思维导图拓展 Map Expansion（2026-09-05 · 方案 2026-09-05-mindmap-expansion 已批准「全按推荐」）

把导图从「课时结构的静态挂图」升级为「学习导航 + 自测骨架」。四批 10 批次全部落地。布局几何保持 `mindmap-layout.ts` 单一事实源，缩放/平移全部是 viewBox 变换，PDF 讲义零影响。

#### 交互补齐（M1）

- **生成端树质量约束**：SYSTEM_PROMPT 新增第 6 条——根=课时主题、第一层 3-6 主分支、整体 3-4 层、名词短语 ≤20 字、覆盖全讲（此前对树零约束）。
- **导图视图内子工具栏**：展开到 L1/L2/L3（折叠集=纯共享函数 `collapsedSetForMaxDepth`）、全部收起/展开、标题搜索（命中高亮描边+自动展开祖先+滚动定位首个命中，非命中降透明度）。
- **缩放与平移**：Ctrl/⌘+滚轮以指针为锚点缩放（0.4x–3x）、空白处拖拽平移、`+`/`-`/`0` 键盘、「重置视图」；普通滚轮保持原生滚动。

#### 内容联动（M2）

- **TreeNode.terms 概念锚定**（数据契约六处同步）：节点可锚定 concepts 的 term；归一层按 term 集合精确校验，编造项丢弃（evidence 纪律树版）；旧笔记零迁移。markdown 导出大纲带 `（概念：…）` 注记，PDF 节点带小字副行（`showTerms` 可选，缺省几何零变化）。
- **节点 ℹ️ 信息浮层**：主体点击=折叠不变、ℹ️ 钮=浮层（热区分离）；浮层含关联概念定义、锚定自测题（复用 QuizCards 翻面）、「在详细笔记中查看」跳转（概念卡 `data-concept-term` 锚点 + rAF 滚动居中）。
- **回忆模式**（Karpicke & Blunt 2011 提取练习）：depth≥2 标题同面色块遮罩、逐个点击揭示、「全部揭示」、退出复位；与搜索互斥（进回忆清空并禁用搜索输入）。

#### 结构增强（M3）

- **跨节点关联线**：`conceptLinks` 契约（from/to 按 term 先 title 后解析，编造端点/自链/超长 label 归一层丢弃）；屏幕低饱和虚线+关系词标签，PDF 同源渲染；端点被折叠时该线不渲染。
- **焦点模式**：双击分支节点下钻为根重新布局，面包屑「全图/分支A/…」逐级返回；折叠集在全路径空间存储、焦点内外双向映射语义保持。
- **导出 SVG**：`treeToSvg` 纯函数（强制纸白色板、XML 转义、terms 副行、关联线）+ 新通道 `notes:exportSvg`（`SEU_SVG_PATH` 测试缝）。

#### 课程级（M4）

- **课程总导图**：新通道 `notes:courseTree` 聚合全部课时最新版树（零新模型调用；坏档跳过并计数；课序复用「第N节」A4 比较器）；课程卡新增 GitBranch 入口按钮，模态 CourseMapDialog 复用导图全部交互（层级/搜索/缩放/焦点/回忆）。不引入跨课时概念链接。

#### 顺修

- App.tsx 在 git 索引中名为 `app.tsx`（磁盘为 `App.tsx`）——按大写路径 `git add` 静默未命中，M3.3/M4.1 两批接线漏提交（96aa807 补上）；顺修 main.tsx 与两个测试的 `./app` 大小写导入（TS1149）。

#### 首页一致性与 Provider 重设计（2026-09-05 · 方案 2026-09-05-home-consistency-provider-redesign 已批准）

用户实测反馈 4 项 + 排查新发现 3 项，五批全部落地，提交 fcb21c4…90e8476。CDP 几何探针验收：任务/追问空态卡片与页头距离统一 14px（原 14/24 不一致）、侧栏「手动添加」左缘对齐 14px 文本轴（原 12px）。

#### 首页原始状态

- **回首页不再残留旧笔记**（fcb21c4）：`clearLesson` 此前只清课时选择不清笔记状态——点品牌回首页后笔记 tab 照渲染上一节课的正文（且导出按钮已隐藏，呈半残态）。
- **冷启动回到干净首页**（fcb21c4）：UI 快照（选中课时/展开态/页签）从 localStorage 改为 sessionStorage——收割/登录的主窗口导航往返照常恢复上下文（批C 特性保留），冷启动不再落在上次的课时和笔记页。
- **空态不再显示五视图工具栏**（fcb21c4）：没有笔记时「详细笔记/思维导图…」切换与导出按钮组整体隐藏（原样渲染但无内容可切，误导）。
- **笔记空态卡片**（6aa31b1）：首页笔记 tab 与任务页同构——引导卡片 →「全部笔记（最近 200 条）」小节标题 → 库列表（原只有一行淡字）。

#### 间距与对齐

- 空态卡片的垂直 margin 收归容器（7944dc4）：普通流里与相邻 margin 合并、flex 容器里原样保留，正是追问页空态卡片比任务页低 10px 的根因。
- 侧栏「手动添加（后备）」补 2px 水平内边距，对齐侧栏文本轴（7944dc4）。

#### Provider 设置重设计（171de44）

- **按能力拆模型输入**：勾选的能力各自一个模型框（ASR 占位提示专用语音模型），保存按能力分别绑定——数据层本就 per-capability 绑定，修复「勾 ASR 转写配对话模型一键保存成功」的踩坑结构。
- **区块重排**：能力说明（三条能力 × 管线角色）→ 已配置列表（或空态卡片）→ 折叠的添加表单；预设即名称，消除预设下拉与名称输入重复显示。
- **行内编辑**：Provider 行新增「编辑」（回填表单、id 透传防改名分叉、空 Key 保留原 Key）+ baseUrl 与每能力绑定徽标展示。
- **测试连接需 API Key**（原空 Key 可点必失败）。

#### 设置页

- 任务缓存输入框随 settings 异步加载回填（90e8476）——设置页签作为初始页签恢复时，输入框不再一直空白被误读为未配置。

## [0.5.0] — 2026-09-05 · 全面设计审查整改（方案 2026-09-05-design-review-remediation 已批准）

v0.4.0 全面设计审查（管线/数据/安全三路深查 + 渲染层走读）发现 4 P0/20+ P1/15+ P2，八批全部落地，提交 90fc441…59c5943。测试 463 → 525（+62），smoke 22/22。

### 安全（红线级）

- **JWT 加密落盘**（A1）：session.bin 的 jwt 字段原为明文 JSON（注释却称 encrypted at rest）——现与 cookie 同走 DPAPI；旧明文格式兼容读取，下次保存自动转加密。
- **直链不入 lessons 表**（A2/A3）：legacy JSON 路径补 sanitize；任务成功终态即清 fetching_course 直链交接（原含 auth_key 的完整直链长期滞留库内）。
- **脱敏收口**（A4）：redact 补 Bearer 值/cookie 多对/jwt-token 三漏点；ffmpeg stderr 回显直链的错误出口（DB+IPC）统一过 redact；net-trace 过 redact+URL 只记 query key+7 天轮转。
- **IPC 面封死**（E1）：全部 42 个 handler 经 sender 校验——学校平台页带着 preload 桥加载时，其页面 JS 再也调不动任何 IPC（「通道均只读」旧定性作废）。
- **导航守卫**（E2）：will-navigate 白名单（应用+学校三域）、window.open 一律拒绝、权限请求一律拒绝。
- **PDF 导出 token 化**（E3）：对话框签发一次性 5min token，写文件只认 token——渲染层指定任意路径写文件的能力移除。
- **其余**（A5/A6/A7/A8/E4/E5）：cookie 回灌一律 HttpOnly；Provider 编辑留空=保留原 key；SchoolClient 30s 硬超时；logout 清 default+legacy 双分区并 await；revealFile 限 exports/attachments 域；Provider baseUrl 强制 https（本机调试豁免）。

### 管线（P0 修复）

- **续跑自动降级**（B1）：重试时校验各阶段真实输入，URL 过期（auth_key 6h 新鲜度）/音频被 24h 清理回收/换缓存目录三个死局场景自动回退到最早可重建阶段并发人话进度事件——断点续跑在最常见重试场景下不再失效。
- **转写分片 checkpoint**（B2）：已完成分片落库，重试只传缺失分片（原第 20/23 片失败全量重传）。
- **视频流 .ok 断点**（B3）：双流各自完成标记+单流 3 次重试——重试只重下失败的流（原 810MB 断一次全重下）。
- **下载韧性**（B4/B6）：416=已下载完整（原会删掉完整文件）；磁盘 <5GB 人话拒绝。
- **队列不变量**（D1/D2/D3/D5）：排队上限 3/同课去重收进主进程（原只在渲染层）；重复入队拒绝；出队跳过排队中被取消的任务；删除绕过队列的 tasks:run 死通道；取消 pending 任务不再触发 CHECK 违例（原任务从此不能取消也不能删除）；关窗确认/取消覆盖整个队列。
- **生命周期**（D4/D6/D7/D8）：Tray 后台运行真正兑现「后台继续运行」承诺（窗口收托盘、队列排空自动恢复）；summarizing 可取消（signal 透传 provider 请求）；音频/关键帧/切分全 ffmpeg 调用统一超时+停滞检测；阶段开始事件的百分比=上一阶段完成值。

### 数据与渲染

- **资料库迁移重做**（C1-C4）：真源改为 userData 库外引导指针（原指针写进旧库 settings 无人回读——迁移功能实际不成立）；库内附件路径改相对+迁移时改写存量；异步分批复制+进度事件+任务守卫；启动失败弹窗+日志，永不静默白屏。
- **数据契约**（F1/F2/F3）：quiz「无锚即弃」强制执行；入库前按真实证据集过滤捏造引用（剔除计数进 toast）；concepts/formulas 的 refs 同过 mm:ss 修复。
- **附件按需加载**（F4）：清单+单图两条通道，渲染层 per-ref 缓存渐进出图（原几十 MB base64 一次性进 IPC/内存）；PDF 打印先全量解析再渲染。
- **增长护栏**（F5/F6）：迁移 008 补 tasks/qa 排序与 course_id 索引；笔记版本历史上限 10 版。
- **ErrorBoundary**（G2）：渲染异常不再白屏——App 与笔记视图双层人话恢复卡+日志上报。
- **杂项**（C5/F7/H1/H2/H3）：settings key 收敛+主题白名单；formatTime/labelOf 三处归一；删除死代码 pipeline.ts（测试数例外已获批）；Crashpad 转储周清理；ffmpeg/ffprobe 启动指纹入日志。

### 明确不做（本轮）

- HTTP Range 视频下载器（.ok 断点+重试已覆盖主要代价）；electron-updater 自动更新与代码签名证书（分发规模未到，等真实需求）；关键帧 pts 精确化（fps 采样下时间戳本就精确，审查前提不成立）；repairJsonCandidate 括号深度感知。

## [0.4.0] — 2026-09-05 · v0.3.1 全面 UX 审查整改（方案 2026-09-05-ux-audit-v031 已批准）

装机实测 5 主诉 + 全面审查 12 发现，六批落地（A 导航骨架/B 布局统一/C 追问闭环/E 细节/D 导图折叠/F 键盘），提交 92528bb…9050752。

### 新增

- **左上角回首页**（批A）：品牌区按钮化——点击回到起始态（清课时选中 + 任务页 + 侧栏回顶）；品牌旁「课程名 / 课时名」面包屑，点课程段清课时（WinUI header 职责）。
- **课时身份胶囊 LessonChip**（批A）：任务/笔记/追问三页统一页头右侧显示「课程 · 课时」，带同课课时下拉快切（留在当前页签）；任务页裸 ID 行删除。
- **追问乐观回显**（批C）：提问后立即显示自己的问题 + 「思考中」气泡，答案返回原位替换；跨课时切换守卫防答案串页。
- **追问时间戳**（批C）：问答气泡右下角相对时间（刚刚/N 分钟前/…，超一周全戳）。
- **导图折叠 caret + 计数胶囊**（批D）：有子节点常驻 ▸/▾ 指示（分支方向动线 + 圆形热区），折叠态显示后代数胶囊，删「…」省略号后缀；**FLIP 平滑折叠过渡**（节点滑动重排 + 新节点淡入，reduced-motion 降级）；层级编码（连线 58%/34%/22% 按深度衰减、节点盒三层填充渐浅 + 深层虚线）。
- **Ctrl+1..4 切页签**（批F，页签按钮带快捷键提示）。
- **收藏确认**（批F）：星标点击 toast 确认 + pinned 态底色加强。
- **导出闭环**（批E）：Markdown 导出 toast 补「打开所在文件夹」（PDF/Anki 已有）。

### 变更

- **单一内容列**（批B）：全应用统一 `--content-max: 860px` 靠左——任务/追问/设置面板、笔记工具栏、问答流、设置块共用同一左缘；笔记阅读列 680 靠左；试卷头居中→靠左；导图视图唯一破格全宽。
- **追问无笔记诚实守卫**（批C）：输入不门控（反门控），但占位/空态/toast 明示「回答不基于笔记」；main 侧 `buildQaMessages` 无笔记且无转写时注入禁编造提示。
- **空态统一**（批E）：NoteViewer/QaPanel 页面级空态统一 EmptyState 卡；设置页「笔记导出」「日志」拆行。
- **修存量 bug**（批D）：导图折叠计数徽标数字一直算错（路径解析多走一层 + 按叶数计）——改为按后代节点总数。
- 遗留清单收口：错误 toast `role="alert"`（⑨）、ProviderPanel 标题跳级（④）、笔记页缺页标题（④ 前半，批A 补齐）。
- 测试 443 → 463（+20），smoke 22/22。

## [未发布] — 追问坞悬浮小卡片整改（2026-09-22，方案 2026-09-22-qa-dock-float-window.md）

Andiii 四轮反馈递进收敛（原话见 PROGRESS.md）：只在笔记页展示 → 右边一个不大的悬浮小卡片 → 再瘦长且不压笔记 → 删掉溢出的课程切换栏。十个提交 c32c16a…627afae，四门禁 + smoke 40/40 + 探针实测全绿。

### 变更

- **追问坞只在笔记页渲染**：任务页/设置页不再常驻（用户的使用逻辑是点开笔记才追问）；折叠入口钮同样只在笔记页。
- **形态 = 右侧悬浮小卡片（单一 fixed、无断点）**：右缘对齐内容盒右缘（24px）、垂直居中；**宽 = 笔记右侧空白本身**（默认窗 260px，封顶 260/下限 200），高随对话内容（`max-height: min(84vh, 720px)`）；折叠后是同一位置的入口钮。「坞档 min-width 1400」随本方案取消——宽屏方向零 min-width 断点，宽屏适配继续靠窗口缩放。
- **零重叠结构**：坞展开时笔记盒收到阅读轴 640（与题头/正文同轴），工具行/封面/时间线 chips 全部让出——修掉旧 380px 卡片在默认窗压住「导出 PDF 讲义」右端约 106px 的问题（P43 实拍揪出）。
- **坞头精简**：删掉课时切换 chip（用户明示「在笔记内部针对当前笔记提问，不需要这个」；切课时在侧栏课程树/笔记题头 chip/顶栏面包屑三处都可做），只剩「追问 + 收起」。
- **坞内排版归 token**：近期追问行不再写死 220px（「在哪」可压缩带 45% 帽、「问什么」省略）；卡片头部防挤爆；`.qa-a/.qa-q/.qa-input` 三条 padding 出基线清单（基线只减不增）；气泡内长 token（网址等）可断行。
- **卡片窗口感**：头部分隔线、输入框与按钮等高、「对话流 ↔ 输入行」间距单点定义（不再双倍 gap）。
- **折叠态升级为悬浮小球**（P46，用户「我认为这个小窗口应该是可以折叠的，比如折叠成一个悬浮小球」）：折叠功能本来就有，旧形态是文字药丸；现为 44px 圆形图标钮（问号气泡图标、accent 填充），与展开态卡片同一位置（右缘、垂直居中），点击恢复。
### 修复

- **有序列表编号全部变成「1.」**（P49-1）：`.md-lite .md-list` 的 flex 布局让 Chromium 把 `<ol>` 编号退化成「1.」（Playwright A/B 实证），QA 回答与笔记正文的有序列表全中招；改回 block 布局 + `li+li` margin，并补「列表容器不得 flex」的钉子。
- **追问小卡片宽度「锁死」**（P49-2）：封顶 260 → 吃满笔记右侧空白（封顶 400）——宽屏下左缘不再悬空一大块（修前最大化时悬空 348px）。
- **追问小卡片高度**（P50-1）：最小高 380→300、上限改 `min(56vh, 560px)`——问答输出再长也不撑大卡片。
- **追问小卡片跟正文一起出现**（P50-2）：滚到题头 hero 带（封面/课程名/章节概括）自动收成小球，滚进正文自动展开；用户手动收起/展开后手动意志优先。输入框 placeholder 缩为单行，Enter/Shift+Enter 说明移入悬停提示。

### 变更


- **笔记工具行重排**（P48，用户「笔记下面的那些按钮布局太混乱了，一点也不整齐，也不美观，不符合正常人的审美和使用逻辑」）：9 键 2 行的平铺改为**一行三组**（维护 · 输出 · 主行动，组内不换行、组间才换）——课时导航（上一节/下一节）移到题头行 chip 旁；次要导出（Anki / Markdown / Obsidian）收进「其它导出 ▾」菜单，「导出 PDF 讲义」主行动留行尾贴右。实测工具行 9 键 2 行 → 5 键 1 行、横向溢出 0。
- **展开/折叠零布局变化 + 卡片加长**（P47，用户「点击之后整个布局会变……我不想让它发生任何的布局变化；窗口也最好再做长一点」）：笔记盒在笔记页**常驻 640 阅读轴**（追问卡槽位常驻，不再按展开态收窄），CDP 双态实测题头横条/工具行/「导出 PDF 讲义」/正文列十项几何逐项一致；卡片改 `absolute` 挂 `.app-main`（内容区垂直居中，不伸进顶栏），最小高 380px、上限内容区高−32px（默认窗 662px），空对话不再缩成 165px。

### 修复

- **截图/探针的静默失效**：`ui-shots.mjs` 与 `ui-probe.mjs` 仍点击 P36 已删除的「追问」tab（找不到按钮静默 no-op，量到/拍到的其实是当前页）；改为量笔记页带坞，并新增「任务页/设置页无坞」「坞宽 ≤ 封顶且高 ≤ 84vh」「垂直居中偏差」判据；README 冒烟条数同步为 40。

## [未发布] — UX 深审二期整改（2026-09-04，方案 2026-09-04-ux-deep-audit-fixes 已批准）

第二轮全量深审 23 项（A 档 7 + B 档 6 + C 档 10），五批提交 41f52a2…689fed4。

### 新增

- **任务排队**（批3 B1）：运行中可「排队下一节」（上限 3、同课去重）；排队任务徽标 + 「取消排队」。
- **跳转预期管理**（批3 B2）：登录/抓目录跳学校页前确认对话框（说明窗口行为与时长），带「以后不再提示」。
- **课时导航**（批2 B4）：笔记工具栏「上一节/下一节」（同课程按节数）。
- **多能力绑定**（批4 B3）：Provider 一次录入勾选绑定 asr/多模态/文本——同一把 Key 不再录三遍。
- **空课程删除**（批4 C6）：`school:removeCourse` 仅限从未产生笔记/任务的课程（级联红线双端校验）。
- **缓存目录浏览**（批4 C10）：`settings:chooseCacheDir` 文件夹选择对话框。

### 变更

- **Provider 前置校验**（批1 A1）：创建任务前检查能力绑定——不再下载转写 30 分钟后才发现 summarizing 必败。
- **完成去向**（批1 A2）：成功 toast 带课时名与「查看笔记」；任务行「笔记」按钮直达。
- **任务可读名**（批1 A3+C1）与**重跑提示**（批1 B6）。
- **课时按「第N节」升序**（批2 A4，修复收割逆序 + L10<L2 字典序）；**IME 回车守卫**（批2 A5）；**追问答案 Markdown 渲染 + textarea 换行**（批2 A6/C2）；**空态区分**（批2 A7）；图集点击放大（C3）；设置路径悬浮全文（C5）。
- **行内取消**（批3 B5）：列表中运行/排队任务可直接取消。
- 退出登录确认（C4）、设置页版本号（C7）、登录后「去选课」承接（C8）、**选中课时智能切页签**（批5 C9：已处理→笔记页、未处理→任务页）。
- **修复 mount effect 无限重跑**（批5）：openLessonNotes 身份随 tree/noteIndex 翻转致 effect 死循环（vitest OOM 根因），改经 ref 间接订阅。
- 测试 424 → 443（+19），smoke 22/22。

## [未发布] — 用户实测六问题整改（2026-09-04，方案 2026-09-04-field-ux-fixes 已批准）

装机实测反馈 6 条，五批落地（A 布局/B 笔记库/C 收割/D 命名/E 导图），提交 6cbda26…c3c0c97。

### 新增

- **跨课时笔记库**（批B）：`notes:list` 只读通道——未选课时也看得到全部已生成笔记；笔记页空态改为笔记库列表（课程·教师·课时·版本·时间），点一条 = 选中该课时，追问/导出/重新生成随即全部可用。
- **最近追问**（批B）：`qa:recent` 通道——追问页空态显示跨课时最近 50 条问答，点击进入该课时上下文继续问。
- **收割全程可见**（批C）：`school:harvestState` 通道（inflight + outcome，seq 去重）——抓取课时目录时窗口跳走再回来：侧栏显示「正在抓取课时目录…」、完成 toast「已抓取 N 节课时」并自动展开定位到该课程、失败不再静默吞掉。
- **界面状态持久化**（批C）：localStorage 快照（展开课程/选中课时/全部课程组/页签）——收割、登录等导致的 renderer 重载不再回到「顶部+全折叠」，重启同样恢复。
- **导出命名规范化**（批D）：`noteExportBaseName` 纯函数——三种导出（Markdown/Anki/PDF 讲义）文件名统一为「课程名 - 教师 - 课时标题」（空段省略），Markdown 内文标题同步；不再出现裸「第3节课.md」。

### 变更

- **布局稳定**（批A）：主内容区 `scrollbar-gutter: stable`——任务筛选切换不再挤动卡片宽度（侧栏 F3 同款）。
- **阅读列居中**（批A）：笔记/追问/设置/Provider 表单居中，全屏不再左侧一条右侧大片空白；思维导图视图破格占满内容区宽度。
- **思维导图完整显示**（批E）：`wrapTitleLines` 多行换行（与盒宽同一 CJK 单位模型 + 行首标点禁则），per-node 高度，交互导图与 PDF 讲义共用同一几何；两处字符截断删除——任何长度完整显示。PDF 缩放补高度维度防导图跨页截断。
- smoke 桥面登记 `notes.list`/`qa.recent`/`school.harvestState`；smoke 修潜伏 bug（CDP target 未命中时 `{ok:true,value:undefined}` 提前短路）。
- 测试 404 → 424（+20），smoke 19 → 22。

## [未发布] — 笔记演进批次 2.2：Anki 导出（2026-09-04）

路线图 Phase 2（D2 已拍板：TSV/CSV，不做 .apkg——零新依赖）。真实库 e2e：概念卡 7 行 + 自测题 5 行，3 列格式，空堆跳过验证。

### 新增

- **Anki TSV 牌堆导出**：`notes:exportAnki` 通道 + `ankiDecks` 纯函数（`src/shared/notes/anki.ts`）——概念卡（term → definition）与自测题（question → answer）各一个 TSV 文件，每行第三列为来源课时标题；字段内 tab/换行折叠为空格（兼容所有 Anki 版本的纯文本导入）；无数据的堆整堆跳过。
- **导出交互**：笔记工具栏「导出 Anki」按钮；系统保存对话框选第一个文件（默认名 `safeFileName(课时)-Anki-概念卡.txt`），其余牌堆按派生名写至同目录；成功 toast 带「打开所在文件夹」动作（revealFile）。`SEU_ANKI_PATH` 环境变量为 e2e 测试缝（同 SEU_PDF_PATH 模式）。
- Anki 导入用法：Anki「文件 → 导入」选 TSV，字段映射 Front/Back（+来源列可忽略或映射自定义字段），导入向导中选择目标牌组即可分堆。

### 变更

- smoke 桥面清单登记 `notes.exportAnki`。
- 测试 391 → 399（+8：TSV 行/转义/空堆跳过/文件终止换行、IPC 两堆写入与空堆报错、按钮存在性与接线）。

## [未发布] — 笔记演进批次 2.1：Quiz 自测题（2026-09-04）

路线图 Phase 2 核心批次（D1 已拍板：问答翻转）。真实课时 1690625-L0 重新生成验证通过：6 题（3 概念锚定 + 3 考点锚定），要点视图翻面卡真实渲染。

### 新增

- **Quiz 数据契约**：`NoteSchema.quiz: [{question, answer, source: 'concept'|'examCue', term?}]`，旧笔记 default `[]` 零迁移；归一层过滤无锚/空题（无锚题不收）。**六处同步**（note-craft SKILL §0）：schema 归一、要点视图「自测题」块投影（空省略）、markdown 导出（编号 Q/A + 锚点行）、PrintHandout（题面|答案左右分栏，`break-inside: avoid`）、QuizCards 组件、四层测试。
- **问答翻面卡**：要点视图先显示问题，点击翻面看答案（Preact `useState` 集合翻转，零依赖）；每题带「概念 · term」/「考点」锚点标签；再次点击收回答案。
- **同轮出题 prompt**：summarize 一次调用同时产出 quiz（置于 JSON 末位字段防稀释总结质量），要求 5-8 题、逐题锚定概念/考点、禁止超纲凑数。
- **Provider 请求硬超时**：chat 10 分钟 / ASR 分片 5 分钟（`AbortSignal.timeout`，超时走 network 错误链路）——G0 观测：大 body summarize 请求在代理链路上会静默挂起，此前无超时导致 UI 永久「生成中…」。

### 变更

- 模型输出容错（宽容归一延续，真实调用取证）：`formulasAndSteps.kind` 超纲值降级为 `operation`（保留内容）；`examCues`/`questionsAndGaps` 的对象形态提取其文本字段。
- 测试 381 → 391（+10：quiz 归一/锚定过滤、kind 降级、字符串列表提取、要点视图投影与空省略、翻面交互、导出、PrintHandout、超时 signal 传递）。

## [未发布] — 笔记演进批次 1.3：证据引用命中率（2026-09-04）

路线图 [docs/plans/2026-09-04-note-evolution-roadmap.md](docs/plans/2026-09-04-note-evolution-roadmap.md) Phase 1 可观测项。

### 新增

- **引用命中率度量**：`evidenceHitRate` 纯函数（`src/shared/notes/evidence.ts`）统计 timeline 证据引用精确命中附件的比例（引用按唯一 ref 去重；判定口径 = 实际发送给模型的素材）。`notes:regenerate` 返回值新增 `hitRate: {hits, total}`。
- **引用命中显示**：重新生成成功 toast 显示「已生成第 N 版笔记，引用命中 H/M」；笔记工具栏常驻「引用命中 N/M」徽标（title 说明口径），笔记无证据引用时整块隐藏（空 section 纪律）。

### 变更

- 测试 376 → 381（+5：命中率全命中/部分命中/全不中+去重与零引用边界、regenerate IPC 返回契约、徽标渲染与隐藏条件）。

## [未发布] — UI 视觉整体升级 «文楷纸张·礼堂墨绿»（2026-09-04，用户批准）

方案：[docs/plans/2026-09-04-ui-visual-overhaul.md](docs/plans/2026-09-04-ui-visual-overhaul.md)（分支 `ui-visual-overhaul`，V0-V6）。只动视觉层与纯展示 DOM，业务行为零变更。

### 新增

- **设计语言 «文楷纸张·礼堂墨绿»**：暖宣纸底 `#F5F1E6` + 礼堂墨绿 `#00432B` + 铜金 `#6E5426` 的完整令牌系统；浅色«宣纸»/暗色«夜林»双主题（暗色一律用鲜叶绿 `#7CC791`——墨绿在暗面对比仅 1.53:1，全部色对经脚本复核 WCAG AA）；feTurbulence 纸纹颗粒铺底；圆角三档 4/6/10px、模糊阴影只留给 toast/dialog，层次靠表面色阶+1px 发丝线。
- **四层字体系统**（unicode-range 切片打包，离线零网络）：霞鹜文楷 Screen（品牌/标题/试卷头）、思源宋体（笔记正文 15.5px/1.85、660px 行长度量）、思源黑体（界面 chrome）、JetBrains Mono（时间戳/数字/路径，tabular-nums）。
- **签名三件套**：①试卷头——笔记页顶部文武线夹楷体课名·教师·课次；②管线印章轴——六阶段 lucide 图标圆点、完成段绿→铜渐变连接线、流光同款渐变；③大礼堂柱廊剪影 SVG——品牌标、空态卡、设置页脚「止于至善」铭。
- **墨章状态**：历史行状态徽章改为单字楷体方印 成/败/行/停（取消如实盖「停」），长文案进 tooltip。
- **AI 出处着色**：追问回答带绿→铜渐变边+淡绿洗底+「AI」角标，用户提问为纸色便签——人机内容一眼可辨。
- **学科墨水书脊**：侧栏课程从圆角卡片改为书脊行——2px 确定性学科色条（六色封闭调色板，FNV-1a 哈希，全部 AA）+ 课程首字楷体墨印。

### 变更

- 图标全面切换 lucide-preact（1.75 描边呼应发丝线）：折叠箭头/收藏星/删除/管线图标；退役 ▾▸★☆✕ 纯文字符号与中文标题上的拉丁式大写+字距。
- 笔记阅读面去卡片化：章节为连续纸面+发丝线分隔；时间戳铜金等宽、最佳引文铜线、概念术语楷体、公式标签三色（公式=铜金/代码=绿/操作=赭）。
- 主窗口 `backgroundColor` 跟随系统主题（暗色系统不再首帧白闪）。
- 修复：证据图集角标缺定位祖先，17 个角标全部叠到视口左下角（截图里神秘的黑色胶囊）。
- **暗色主题调优 «墨面»**（用户实测反馈「过于绿油油」）：画布五面去绿归中性炭色（#0F1211 系），绿色回归「墨水」本位——新增填充层令牌 --accent-fill（暗色 #35714E 深墨绿，浅色不变），主按钮/品牌徽章/进度/完成节点改深墨块+纸字（亮度跳变从 8.69 降到 3.00，杜绝荧光感）；亮叶绿只作文字/细线/小记号。对比度全表复核不低于原值。
- 测试 376 → 381（+5：subjectInk 纯函数、墨章映射、试卷头渲染；class 断言随 DOM 演进同步，数量只增不减）；四门禁 + smoke 19/19 全绿。

## [未发布] — 笔记系统质变（Note Revolution，2026-09-04，用户批准）

方案：五批次计划（生成侧对齐 → 数据通道 → 五视图渲染 → PDF 讲义 → SKILL 沉淀）。工艺规范沉淀于 [docs/skills/note-craft/SKILL.md](docs/skills/note-craft/SKILL.md)。

### 新增

- **思维导图视图**（第五阅读视图）：knowledgeTree 交互式 SVG 导图（纯函数布局：左根、父居中、贝塞尔连线），节点点击折叠并显示隐藏后代数徽标；PDF 讲义复用同一布局函数静态整页输出。
- **时间线图文卡片**：详细笔记的时间线从纯文本行升级为卡片流——时间戳胶囊 + 标题 + 详情 + 转写引文 + **自动绑定的课堂关键帧缩略图**（点击放大）。图片绑定三层对齐：笔记 evidence 引用精确匹配 → 时间就近关键帧（≤90s）兜底 → 无图纯文字；旧笔记无需重跑即可获得配图。
- **证据 ID 标注发送**：多模态总结请求中每张图片前插入 `[图片 N/M] 类型 | 证据ID | 时间` 标注并要求模型原样引用——修复模型编造散文式证据引用（如「超参数调整演示幻灯片」）导致图片对齐链路断裂的问题；格式不符的引用在归一层直接过滤。
- **PDF 整册讲义导出**：主窗口 printToPDF（零新依赖、矢量文本、规避本机第二渲染器故障）——封面（课程/课时/教师/生成时间 + 概览摘要）→ 整页知识导图 → 时间线配图卡片 → 概念双栏 → 公式/代码分块（代码围栏）→ 方法论 → 考点/缺口卡 → 三列课堂画面图集；A4、页码页脚、卡片防跨页断裂；`SEU_PDF_PATH` 环境变量为 e2e 测试缝。
- **笔记重新生成**：`notes:regenerate` 复用已存转写/关键帧仅重跑总结阶段（不重下载视频）；输入校验前置（缺转写报真实原因）、任务排队/运行中拒绝。
- **附件数据通道**：`notes:attachments` 把关键帧/PPT 页读为 CSP 安全的 base64 data URL（8MB/张上限、坏文件跳过）。
- **md-lite 受限 Markdown 渲染**：自研零依赖解析器（##/-/1./>/**粗体**/`行内码`）产出 token 树，渲染层只输出 Preact JSX——零 innerHTML、零 XSS 面。
- **概览/方法论的 Markdown 结构化**：system prompt 要求 LLM 以 ## 小节 + 列表组织 overview/methodology。

### 变更

- 阅读视图 4 → 5（+思维导图）；投影升级为**块模型**（paragraph/markdown/tree/timeline/concepts/formulas/callout/steps 八类 ViewBlock），空 section 省略不渲染。
- Markdown 导出升级：粗体时间戳、转写引文（> 引用）、证据标注、代码围栏、考点/缺口章节。
- 测试 323 → 373（+50：证据对齐纯函数、两个 IPC 通道、PDF IPC、块投影、md-lite、导图布局、五视图组件、PrintHandout）；smoke 桥面清单同步 4 个新方法。

## [0.3.0] - 2026-09-04

UX 深审整改（方案 [docs/plans/2026-09-03-ux-overhaul.md](docs/plans/2026-09-03-ux-overhaul.md)，用户批准「全按推荐」）：让用户的学习浮上来、任务随时可停、界面站上成熟设计体系。

### 新增

- **「我的学习」聚合区**（侧栏常驻）：已提取（有笔记的课程自动识别，按最近任务倒序，无需任何手动动作）→ 我的收藏（星标）→ 同课其他老师（仅在有内容时出现）；已提取/我的收藏两组在 ≥2 门课时可折叠；三组为空时给出可操作引导。全部课程折叠为「全部课程」组，按 150 门增量渲染。
- **任务随时可停**：取消信号接入全部 ffmpeg 阶段（音频/关键帧/分片切割）与 ASR 分片循环、下载循环；取消 2 秒内生效且如实显示「已取消」；执行器抛异常不再卡死任务行。
- **历史记录可读可管**：JOIN 课程/课时名（替代裸 ID），每行附**教师·上课时间·教室**；状态筛选 chips；单条删除（连带产物与缓存）与「清空记录」（带自绘确认对话框）。
- **错误说人话**：`shared/errors.ts` 把 ERR_CONNECTION_* 等网络错误码与 ffmpeg 处理失败映射为场景+动作的中文提示，原文保留在 tooltip 与日志。
- **下载进度有形状**：任务卡显示「已下载 412.3 MB · 2.1 MB/s」。
- **关窗确认**：任务运行中关窗询问「后台继续运行 / 取消任务并退出 / 返回应用」。
- **重登后重试引导**：登录成功统计 session_expired 失败任务，toast 带「去任务页」动作。
- **Provider 预设与测试连接**：OpenAI/DeepSeek/硅基流动/小米 MiMo 预设一键填充；「测试连接」经主进程探活（值仅存内存）；ASR 模型提示。
- **自绘确认对话框**：替代 window.confirm（Provider 删除、历史清空）。
- **Tailwind v4 基建**：`@tailwindcss/vite` 接入 renderer；令牌桥接既有 CSS 变量（语义色随明暗主题）；不启用 preflight 保证存量样式平滑；MyStudyPanel/Dialog 为首批新体系组件。

### 修复

- 取消被伪装成普通失败（AbortError 语义归位）——之前下载中取消会显示莫名的「下载视频失败」。
- 侧栏加 `scrollbar-gutter: stable`：展开「全部课程」出现滚动条时不再挤压布局宽度（实测反馈的左侧栏跳变）。
- 主窗口页签（主区+笔记视图）补齐 ARIA tablist 键盘导航（roving focus + 方向键）。
- 主窗口 minWidth/minHeight + 背景色（消除白闪，遗留清单 #2）。
- 搜索 300ms 防抖（遗留清单 #10）。

### 变更

- **「我的课程」更名「我的收藏」**：平台线上的「我的课表」与真实上课安排有出入（用户实测结论），从登录信息拉课表不可行——星标语义定为收藏，不做课表同步；同课推荐改为基于收藏课程。
- 测试 301 → 323（取消语义/历史管理/错误映射/聚合排序/折叠分组/Dialog/下载轮询等）；smoke 桥面清单同步（providers:test）。

## [未发布] — 可用性整改（2026-09-03 用户实测反馈）

用户实测安装版 v0.2.1 反馈「不可用」：一打开显示已登录、课程只有开发期的几门、点登录不跳平台。三大根因与修复（方案见 [docs/plans/2026-09-03-usability-overhaul.md](docs/plans/2026-09-03-usability-overhaul.md)）：

### 新增

- **dev/安装版数据隔离**：`app.getName()` 对开发与安装版都解析为 `seu-summary`（productName 不在 package.json 顶层），两者共用 `%APPDATA%` userData——安装版读到了开发期的会话与数据。开发运行现在使用独立的 `<userData>-dev` 目录，安装版保持原目录。
- **会话三态**：本地解析 JWT 的 exp claim（无网络），徽标区分「已登录 / 已过期 / 未登录」，设置页显示会话保存与有效期；过期会话不再冒充「已登录」。
- **登录结果一次性反馈**：主窗口导航会卸载发起登录的渲染层，此前登录失败完全静默（「点了没反应」）。main 侧记录一次性 outcome，回来后的新界面如实弹出成功/失败（含错误码）。
- **校园域名代理绕行 + Fake-IP 预检**：默认会话设置 `*.seu.edu.cn` 代理绕行（系统代理规则污染也能直连）；刷新/登录前 dns.lookup 检测 Clash TUN 的 Fake-IP 解析（198.18/15、172.16/12），命中则给出「加 DIRECT 规则/退 TUN」的具体指引而非无响应。
- **课程分页拉取**：此前只抓全校 t-1 列表（648 页×500 条）的第 1 页——用户自己的课程大概率从未被抓到。现按页拉取（默认 4 页 = 2000 门，`courseListMaxPages` 设置可调），逐页进度提示，侧栏明示「已加载 N 门 / 全校约 M 门」。
- **课程元数据与「我的课程」**（迁移 007）：解析 t-1 记录的 subjCode / 教室（clroName）/ 上课时间（courTimes），课程卡片显示教师·时间·教室（与官网一致）；星标「我的课程」置顶，同课程其他老师的班次（共享 subjCode）自动排前并标「同课」。

### 修复

- **退出登录彻底化**：此前只删 session.bin，浏览器 cookie 罐里残留的有效 SSO cookie 会让下次登录静默复用旧会话，平台 refresh token 也留在 localStorage——现在一并清除。
- 挂载期会话读取加了单次门控：界面依赖抖动导致的 effect 重跑不再可能覆盖用户刚设置的登录态。

### 变更

- 测试 273 → 301（解析纯函数 / 迁移 / IPC 三态与 outcome / netCheck / course-order / 组件交互）；smoke 桥面清单同步（school:netCheck、school:setMine、onRefreshProgress）。

## [0.2.1] - 2026-09-03

从「能跑通」到「好用」的版本：真实课时下载管线全通（V1）、登录闭环与过期恢复（V2）、人性化交互与界面整体重做。

### 新增

- **真实课时下载管线（V1）**：课时详情从播放页收割——视频直链（教师流+屏幕流）与「第N节课」课时目录来自播放页本身（平台 JSON 接口不可参数化）；课程树新增「抓取课时目录」（按需、幂等、自动清理陈旧行）；任务 fetching 阶段在主窗口内完成收割并恢复界面。**真实单课全管线已跑通**：810MB 双流下载 → 音频提取 → 24 片真实 ASR → 关键帧 → 笔记落库（见 MVP 验收 #5）。
- **主窗口内嵌登录（V2）**：登录不再弹独立窗口（本机第二渲染器故障，见 PROGRESS）——主窗口直接进入学校平台完成登录，完成后自动返回应用并刷新课程。完成信号以「平台课程列表接口真实可用」为准（probe 权威），会话（Cookie + JWT）经 DPAPI 加密落盘。`SEU_LOGIN_WINDOW=1` 可回退旧登录窗。**会话过期恢复已活体验证**：退出登录 → 点登录 → 平台授权 → 自动回应用 → 课程自动刷新（636 门课落库）。
- **课程树交互**：侧栏即时搜索（课程/教师/学期/课时名，命中自动展开）、默认收起 + 课时数徽标、全部展开/收起。
- **任务可见性**：窗口重载后自动恢复运行中任务的实时状态；新增「全部任务」视图（跨课时最近 50 条，状态着色）；顶栏任务运行脉冲指示灯。
- **复制 Markdown**：笔记页一键复制到剪贴板（导出之外的轻量路径）。
- **界面整体重做**：«quiet academia» 设计语言——分层中性表面、靛蓝→紫渐变强调、卡片悬浮、任务卡六阶段轨道与进度流光、问答气泡、卡片式 toast、明暗双主题同套令牌调校、reduced-motion 支持。

### 修复

- **ASR 传输校准**：分片 10 分钟 → **120 秒**（实测 MiMo 网关对 >7MB base64 请求体会重置连接）；按 baseUrl 记忆 multipart/JSON 传输方式（网关对反复大 body 404 会 RST）。
- **静音分片不再误杀任务**：单片静音跳过，整课全静音才明确报错。
- **音频流回退**：教师流无音频轨时自动回退屏幕流（现场发现部分课堂教师流无声）。
- **问答请求体序列化**：修复 plain object 被 undici 发成 `[object Object]` 的潜伏缺陷。
- **会话过期识别补全**：jwt-token 时代平台对无会话请求返回裸 401（不再 302 跳 CAS），现正确归类 `session_expired` 并触发重登重试。
- **模型输出容错**：笔记解析兼容时间戳格式偏差与字段漂移（mm:ss/数字串归一、evidence.kind 按引用前缀修正、JSON 修复层）。
- **过期重登重试语义保持**：仅用户主动动作触发登录（刷新课程/点登录按钮），不做静默自动弹窗（spec §2）。

### 隐私说明

- 课时收割得到的**完整签名直链只在任务内部做阶段交接**（随缓存清理删除）；课程库（lessons 表）只保存去除查询串的路径段；直链、Cookie、JWT、auth_key 永不落日志、不入 Git。

### 测试

- 221 → **273** 个用例（41 文件）：播放页收割纯逻辑、主窗口登录编排（三信号/失败恢复/回退开关）、401 会话分类集成、SchoolClient 真实 fetch 全错误路径、进度序列与产物落库端到端等；`npm run smoke` 进程级烟测 19/19。

## [0.2.0] - 2026-09-01

可用性与管线质量大版本（升级计划 U1-U5）：修复「按钮没反应无法使用」的主流程缺陷，UI 整体重做，补齐设置能力，兑现 45 分钟真实课程的核心承诺。

### 新增

- **Preact UI 重做**：组件化三区布局（课程树 / 任务·笔记·追问·设置页签 / 引导卡），CSS 变量设计系统 + 明暗主题（跟随系统或手动指定），toast 反馈与按钮加载态，首次启动三步引导；CSP 收紧 `connect-src 'none'`。
- **设置页**：任务缓存目录可改（写入探针校验，即时生效，可指到其他盘）、资料库迁移（SQLite backup API 复制 db + attachments，失败回滚、重启生效；**不产 .bak 快照——源库即兜底**，要另存一份走设置的「资料库备份」独立入口，2026-09-19 审查整改批6 口径修正）、主题切换、打开日志/缓存/导出目录。
- **Markdown 导出**：笔记页一键导出，走系统「另存为」对话框写入选定路径。
- **任务队列化**：main 侧串行执行器，同一时刻至多 1 个任务，连点不会并发写同一课时；`tasks:runAsync` 入队即返回 + `tasks:progress` 实时阶段/分片进度推送。
- **任务取消**：`tasks:cancel` 经 AbortController 在阶段边界终止，ffmpeg 随之 kill；取消任务标记 `failed(cancelled)`。
- **单实例锁**：二次启动聚焦已有主窗口，不再双开同一 app.db。
- **ASR 分片转写**：音频按 10 分钟边界切片（ffmpeg `-ss/-t`），逐片上传转写并按片偏移拼接——解除 Whisper 25MB 上限，45 分钟以上课程不再失败；进度按片推进。
- **多模态总结真实发图**：PPT 页与去重后关键帧以 base64 data URL 随消息发出（上限 20 张保护 token）；Provider 报 `unsupported_visual` 时自动回退纯文本提示。
- **ffmpeg 超时与停滞检测**：流拷贝下载 30 分钟墙钟超时 + 60 秒输出无增长即终止进程，stderr 尾部进入错误信息。
- **HTTP 下载 Range 续传**：部分文件在重试间保留，服务器支持 206 时从断点续传（PPT/HTTP 文件路径）。
- **日志落盘**：`userData/logs/` 每日一个文件、保留 7 份；Cookie/Key/带鉴权参数的 URL 落盘前一律脱敏；渲染进程错误经 IPC 进入同一日志；设置页可打开日志目录。
- **错误诊断**：迁移 005 给任务记录 `error_kind`（session_expired / cancelled 等），任务卡片与历史显示失败阶段与错误文案。
- **发布流程固化**：`scripts/release.md` 发布清单 + `scripts/verify-asar.mjs` asar 抽验（sha256 对比包内产物与 `out/`），防止再次出现资产过期事故。

### 修复

- **按钮无反应**（v0.1.1 用户反馈）：`tasks:run` 同步阻塞导致 UI 冻结 → 改异步队列 + 进度推送；课程列表不可点击 → 课程树可展开、点课时即选中；操作零反馈 → toast + 加载态 + 持久错误提示。
- **providers:list 泄露明文 Key**：列表通道只返回 `{id,name,baseUrl,hasKey}` 形状，明文 Key 永不离开 main 进程。
- **缓存清理误删运行中任务**：清理跳过与运行中/排队任务同名的缓存目录。
- **会话过期不处理**：invoke 失败统一识别 `session_expired` 并引导重登；任务失败在登录后可从失败阶段重试。

### 测试

- 114 → **187** 个用例（新增 ASR 分片、多模态消息组装与回退、串行队列、取消、ffmpeg 超时/停滞、Range 续传、缓存跳过运行中、settings CRUD、资料库迁移回滚、导出写文件、日志脱敏与轮转、25 个 Preact 组件测试）。

## [0.1.1] - 2026-08-31

修复 v0.1.0 发布事故的紧急重发。

### 修复

- **安装包内容过期**：v0.1.0 安装包内的 `app.asar` 是 UI 主界面与 Provider 设置实装之前的旧构建，导致用户看到的是 Phase 0 脚手架页而非完整应用。v0.1.1 从当前代码完整重新构建。
- **无应用图标**：补充 `build/icon.ico`（6 层尺寸 256/128/64/48/32/16，AI 生成「笔记起飞」方案），接入 electron-builder `win.icon`，安装器与桌面快捷方式不再显示默认 Electron 图标。
- **无快捷方式**：NSIS 配置补充 `createDesktopShortcut` / `createStartMenuShortcut`，安装后自动创建桌面与开始菜单快捷方式。

### 说明

- v0.1.0 的 Git tag 虽指向最新提交，但发布资产构建于更早时点，tag 与资产不一致。今后发布资产必须在打 tag 的同一提交上构建。

## [0.1.0] - 2026-08-30

首个可安装版本（MVP）。

### 新增

- 应用内 SEU CAS 登录，会话 DPAPI 加密持久化（重启免登录），过期检测与重登
- 课程/课时列表拉取 + 手动课程/课时 ID 后备入口
- 任务队列：6 阶段流水线（fetching_course → downloading_video → extracting_audio → transcribing → extracting_visuals → summarizing），失败重试从失败阶段恢复、复用已完成产物
- 媒体管线：教师流音频提取（16kHz mono WAV）、屏幕流关键帧 + 感知哈希去重、平台 PPT 下载、全景流禁下守卫、下载重试（上限 20 次、指数退避）
- Provider：多 Provider 配置、ASR/多模态/文本能力独立绑定、API Key DPAPI 加密
- 多模态结构化笔记（zod schema 校验）+ 四种阅读视图（详细/标准/要点/方法论，同一 JSON 投影）
- 当前课时追问（上下文 = 转写 + 笔记 + PPT + 关键帧 + 历史问答）
- 成功后删除临时视频/音频；>24h 缓存启动时清理
- 三栏桌面 UI（课程/任务/笔记+追问）+ Provider 设置界面
- NSIS 安装包（内置 ffmpeg/ffprobe），GitHub Releases 分发

### 质量

- 114 个自动化测试（19 文件），lint / typecheck / test / build / CI 全绿
- 真实 Electron 启动烟测通过

### 已知待人工验证

- 干净 Windows 机器安装、真实 CAS 登录、真实课程拉取、≥45 分钟端到端、会话过期重登恢复（详见 docs/acceptance/MVP.md）
