/**
 * 批7 (P29, plan 2026-10-18-ux-audit-remediation)：UI 快照的单一读写模块。
 *
 * 原实现长在 App.tsx 里（与侧栏折叠/宽度同一把 sessionStorage 快照）。批7 把
 * 笔记五视图（NoteViewer 本地 state）与任务筛选（TaskPanel/HistoryList 本地
 * state）也纳入这份快照——二者随 tab 切换被卸载重挂、平台往返（harvest/登录）
 * 更是整页重载，不持久化就重置（P29）。抽成模块是为了让组件侧直接读写而
 * 不必把状态层层提到 App：键、形状、合并语义仍然只有这一处。
 *
 * sessionStorage 而不是 localStorage：快照必须活过同窗文档级往返（harvest /
 * 登录把主窗导航到校园域再 loadMainRenderer 回来），但**不能**活过冷启动——
 * 打开应用永远落在干净主页（无课时、任务 tab），2026-09-05 UX 计划的口径。
 */

export const UI_STATE_KEY = 'seu-summary.ui-state.v1'

export interface PersistedUiState {
  expanded: string[]
  currentLesson: string
  allCoursesOpen: boolean
  /** 当前 tab（App 侧 MainTab 的字面量；读出处用 TAB 集合收窄，防篡改值）。 */
  tab: string
  sidebarCollapsed: boolean
  /** 批3 (P1): 拖拽后的侧栏宽度（CSS px）——与 sidebarCollapsed 同生命周期。 */
  sidebarWidth: number
  /** 批6 (P12): 「焦点课程」——进全屏浏览器 / 发起 harvest 时写入，往返返回后
   *  按它展开 + 开组 + 滚进可视区。courseBrowserOpen 本身不持久化
   *  （2026-09-13 决定：往返后落全屏浮层会盖住登录态）。 */
  focusedCourseId: string
  /** 批6 (P12): 焦点课当时的搜索词——恢复焦点课时一并写回搜索框。 */
  query: string
  /** 批7 (P29): 笔记五视图的当前视图（NoteViewer 本地 state 的值）。切 tab 与
   *  平台往返后恢复；滚动位置不做（写入频率高、收益低，PROGRESS 记账）。 */
  noteView: string
  /** 批7 (P29): 任务历史筛选（TaskPanel/HistoryList 本地 state 的值），同上。 */
  taskFilter: string
}

export function loadPersistedUi(): Partial<PersistedUiState> {
  try {
    const raw = window.sessionStorage.getItem(UI_STATE_KEY)
    if (raw == null) return {}
    const parsed = JSON.parse(raw) as Partial<PersistedUiState>
    return parsed != null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/** 合并补丁写回（读-改-写）：多个写入方（App/NoteViewer/TaskPanel）互不覆盖。 */
export function savePersistedUi(patch: Partial<PersistedUiState>): void {
  try {
    const next = { ...loadPersistedUi(), ...patch }
    window.sessionStorage.setItem(UI_STATE_KEY, JSON.stringify(next))
  } catch {
    // Persistence is an enhancement; quota/private-mode failures stay silent.
  }
}
