import { useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { AudioLines, BookOpenCheck, CloudDownload, Download, Images, ScrollText, X } from 'lucide-preact'
import type { LucideIcon } from 'lucide-preact'
import type { TaskProgressInfo, TaskRowInfo } from '../../shared/bridge'
import { humanizeTaskError } from '../../shared/errors'
import { formatRelativeStamp, formatStamp } from '../../shared/format'
import { PIPELINE_STAGES, STAGE_LABELS, stageLabel } from '../labels'
import { ProgressBar } from './ProgressBar'
import { EmptyState } from './EmptyState'
import { PageHeader } from './PageHeader'
import { LessonChip, type LessonChipLesson } from './LessonChip'
import { loadPersistedUi, savePersistedUi } from '../ui-state'
import { Dialog } from '../ui/Dialog'

export interface TaskPanelProps {
  currentLesson: string
  /** 批A: identity of the selection for the header chip (null = none picked). */
  lessonContext?: { courseName: string; lessonTitle: string } | null
  /** 批A: sibling lessons for the chip's quick-switch dropdown. */
  lessonOptions?: LessonChipLesson[]
  /** 批A: chip dropdown selection — switches lesson, keeps the tasks tab. */
  onSelectLesson?: (lessonId: string) => void
  running: boolean
  busy: boolean
  progress: TaskProgressInfo | null
  history: TaskRowInfo[]
  /** Recent tasks across all lessons (shown while no lesson is selected). */
  globalHistory: TaskRowInfo[]
  /** 批C: 全局任务总数（> globalHistory.length 即被截断）。 */
  globalHistoryTotal?: number
  /** 批C 批3: 「显示更多」（按页加长全局任务列表）。 */
  onMoreHistory?: () => void
  onCreateRun: () => void
  onRetry: (taskId: string) => void
  /** 批4: 行级取消带任务 id；返回 Promise 时行按钮按在途态置灰。 */
  onCancel: (taskId?: string) => void | Promise<void>
  /** M1-2: delete one terminal history row. */
  onDelete: (taskId: string) => void | Promise<void>
  /** M1-2: clear every terminal history row. */
  onClearFinished: () => void
  /** A2: open a finished task's note (selects the lesson + switches tab). */
  onOpenNote?: (lessonId: string) => void
  /** 声明批6: 复制这次失败的诊断信息，供用户粘贴进反馈表（应用不上报任何数据）。 */
  onReportError?: (taskId: string) => void
}

type HistoryFilter = 'all' | 'running' | 'succeeded' | 'failed'

const FILTER_LABELS: Array<{ id: HistoryFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'running', label: '进行中' },
  { id: 'succeeded', label: '已完成' },
  { id: 'failed', label: '失败/取消' }
]

/** 批7 (P29): 恢复快照里的任务筛选——无效/缺失值回落「全部」。 */
function initialFilter(): HistoryFilter {
  const persisted = loadPersistedUi().taskFilter
  return FILTER_LABELS.find((f) => f.id === persisted)?.id ?? 'all'
}

function matchFilter(row: TaskRowInfo, filter: HistoryFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'running') return row.state !== 'succeeded' && row.state !== 'failed'
  return row.state === filter
}

/**
 * 批4 + 批6 (H21): 行级在途态——取消/删除 IPC 在途时该行按钮置灰（连点会发出
 * 第二个 cancel/remove）。ref 关掉同一 tick 的连点 race，state 供渲染。
 * 批6 抽到模块级：TaskStatusCard 的「取消任务/取消排队」与全局历史的「显示更多」
 * 也要同一把尺（AGENTS busy 约定：文案加省略号 + disabled + in-flight 守卫）。
 */
function useRowBusy(): { busy: ReadonlySet<string>; run: (key: string, run: (key: string) => void | Promise<void>) => void } {
  const busyRef = useRef(new Set<string>())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const run = (key: string, action: (key: string) => void | Promise<void>): void => {
    if (busyRef.current.has(key)) return
    busyRef.current.add(key)
    setBusy(new Set(busyRef.current))
    void (async () => {
      try {
        await action(key)
      } finally {
        busyRef.current.delete(key)
        setBusy((prev) => {
          const next = new Set(prev)
          next.delete(key)
          return next
        })
      }
    })()
  }
  return { busy, run }
}

/** 课程名 · 课时名 with the raw id as the fallback/tooltip (M1-2). */
function taskLabel(row: TaskRowInfo): string {
  const names = [row.course_name, row.lesson_title].filter((n): n is string => n != null && n !== '')
  return names.length > 0 ? names.join(' · ') : row.lesson_id
}

/** F4: 教师 · 上课时间 · 教室 secondary line (whatever the course row has). */
function taskMetaLine(row: TaskRowInfo): string | null {
  const parts = [row.teacher, row.courTimes, row.classroom].filter((p): p is string => p != null && p !== '')
  return parts.length > 0 ? parts.join(' · ') : null
}

/** 批C: 与笔记库同一条纪律——标题里的数字由数据算出来，截断时说出来。 */
function taskHeading(shown: number, total: number): string {
  return total > shown ? `全部任务（共 ${total} 条 · 这里显示最近 ${shown} 条）` : `全部任务（共 ${total} 条）`
}

export function TaskPanel({
  currentLesson,
  lessonContext = null,
  lessonOptions,
  onSelectLesson,
  running,
  busy,
  progress,
  history,
  globalHistory,
  globalHistoryTotal,
  onMoreHistory,
  onCreateRun,
  onRetry,
  onCancel,
  onDelete,
  onClearFinished,
  onOpenNote,
  onReportError
}: TaskPanelProps): JSX.Element {
  const noLesson = currentLesson === ''
  const hasNoteAlready = history.some((row) => row.state === 'succeeded')
  // 批6 (H21): 「显示更多」的在途态（同 tick 连点会让分页跳两页）
  const { busy: rowBusy, run: withRowBusy } = useRowBusy()
  const moreBusy = rowBusy.has('more')
  const chip =
    lessonContext != null ? (
      <LessonChip
        courseName={lessonContext.courseName}
        lessonTitle={lessonContext.lessonTitle}
        lessons={lessonOptions}
        currentLessonId={currentLesson}
        onSelectLesson={onSelectLesson}
      />
    ) : undefined
  return (
    <section class="task-panel">
      <PageHeader title="任务" chip={chip} />
      {noLesson ? (
        <>
          <EmptyState
            title="先选择课时"
            hint="从左侧课程树点击一个课时即可创建任务；B站视频用侧栏「导入 B站视频」添加。"
          />
          {/* 批2: 全部任务视图同样渲染进度卡——重试/排队中的任务在任何视图都可见，
              不再只在选中课时后才有进度（2026-09-07 用户实测实锤的断层）。 */}
          {progress != null && (
            <TaskStatusCard
              progress={progress}
              taskRow={globalHistory.find((row) => row.id === progress.taskId)}
              onCancel={onCancel}
              cancellable={running}
            />
          )}
          {/* 批2: 一条任务都没有时不渲染「全部任务（最近 50 条）」标题——
              一个空列表不该顶着「最近 50 条」的招牌。 */}
          {globalHistory.length > 0 && (
            <>
              <h3 class="subheading">{taskHeading(globalHistory.length, globalHistoryTotal ?? globalHistory.length)}</h3>
              <HistoryList
                history={globalHistory}
                onRetry={onRetry}
                onCancel={onCancel}
                onDelete={onDelete}
                onClearFinished={onClearFinished}
                onOpenNote={onOpenNote}
                onReportError={onReportError}
              />
              {/* 批C 批3: 与笔记库同一套「分块 + 显式展开」（不做虚拟滚动）。
                  批6 (H21): 防连点——同 tick 点两次会让 limit 一次跳两页（打两次
                  IPC），用行级在途守卫挡住。 */}
              {onMoreHistory != null && globalHistoryTotal != null && globalHistoryTotal > globalHistory.length && (
                <button class="btn small ghost list-more" onClick={() => withRowBusy('more', onMoreHistory)} disabled={moreBusy}>
                  {moreBusy ? '加载中…' : `显示更多（还有 ${globalHistoryTotal - globalHistory.length} 条）`}
                </button>
              )}
            </>
          )}
        </>
      ) : (
        <>
          {/* B1: queueing is allowed while another task runs.
              批6 (T41): 行动按钮进同一行行动条——此前是两个裸按钮，只靠行内空白
              分隔（无容器、无 gap、无对齐）。 */}
          <div class="panel-actions">
            <button class="btn primary" onClick={onCreateRun} disabled={busy}>
              {busy ? '提交中…' : running ? '排队下一节' : '创建并运行'}
            </button>
            {running && (
              <button class="btn danger" onClick={() => onCancel()} disabled={busy}>
                取消任务
              </button>
            )}
          </div>
          {hasNoteAlready && !running && (
            <p class="msg rerun-hint">该课时已有笔记：只更新内容可在「笔记」页用重新生成；重新运行将重新下载并处理整节课。</p>
          )}
          {progress != null && (
            <TaskStatusCard
              progress={progress}
              taskRow={globalHistory.find((row) => row.id === progress.taskId)}
              onCancel={onCancel}
              cancellable={running}
            />
          )}
          <h3 class="subheading">本课时历史任务</h3>
          <HistoryList
            history={history}
            onRetry={onRetry}
            onCancel={onCancel}
            onDelete={onDelete}
            onClearFinished={onClearFinished}
            onOpenNote={onOpenNote}
            onReportError={onReportError}
          />
        </>
      )}
    </section>
  )
}

interface TaskStatusCardProps {
  progress: TaskProgressInfo
  /** C1: the task row (course · lesson identity) when resolvable. */
  taskRow?: TaskRowInfo
  /** B1: a queued task shows a badge instead of the progress card. */
  cancellable?: boolean
  onCancel?: () => void
}

/** V3 印章轴: one lucide glyph per pipeline stage (rail instrument icons). */
const STAGE_ICONS: Record<string, LucideIcon> = {
  fetching_course: CloudDownload,
  downloading_video: Download,
  extracting_audio: AudioLines,
  transcribing: ScrollText,
  extracting_visuals: Images,
  summarizing: BookOpenCheck
}

/** V3 墨章: one-character status seal per task state (cancelled gets 停). */
function sealFor(row: Pick<TaskRowInfo, 'state' | 'error_kind'>): { char: string; seal: string } {
  if (row.state === 'succeeded') return { char: '成', seal: 'ok' }
  if (row.state === 'failed') return row.error_kind === 'cancelled' ? { char: '停', seal: 'stop' } : { char: '败', seal: 'bad' }
  return { char: '行', seal: 'run' }
}

function TaskStatusCard({ progress, taskRow, cancellable = false, onCancel }: TaskStatusCardProps): JSX.Element {
  // 批6 (H21): 取消在途时按钮读「取消中…」并禁用——连点会打第二次 tasks.cancel。
  const { busy: rowBusy, run: withRowBusy } = useRowBusy()
  const cancelBusy = rowBusy.has(progress.taskId)
  const failed = progress.state === 'failed'
  const succeeded = progress.state === 'succeeded'
  // Position of the furthest reached stage on the rail.
  const reached = succeeded
    ? PIPELINE_STAGES.length
    : Math.max(0, PIPELINE_STAGES.indexOf((progress.stage ?? progress.state) as (typeof PIPELINE_STAGES)[number]))
  const queued = progress.state === 'pending' && !succeeded && !failed
  return (
    <div class={`task-status${failed ? ' failed' : ''}`} data-testid="task-status">
      <div class="task-status-line">
        <span class="task-id">任务 {progress.taskId}</span>
        <span class={`task-stage${succeeded ? ' done' : ''}`}>
          {queued ? '排队中（等待当前任务完成）' : stageLabel(progress.state, progress.stage)}
        </span>
      </div>
      {taskRow != null && (
        <p class="task-status-lesson" title={taskRow.lesson_id}>
          {taskLabel(taskRow)}
        </p>
      )}
      <div class="stage-rail">
        {PIPELINE_STAGES.map((stage, i) => {
          const cls = i < reached ? 'done' : i === reached ? (failed ? 'error' : 'active') : 'todo'
          const Icon = STAGE_ICONS[stage]
          return (
            <div key={stage} class={`stage-step ${cls}`} title={STAGE_LABELS[stage]}>
              <span class="stage-dot">{Icon != null ? <Icon size={11} strokeWidth={2} /> : null}</span>
              <span class="stage-name">{STAGE_LABELS[stage]}</span>
            </div>
          )
        })}
      </div>
      <div class="task-progress-row">
        <ProgressBar percent={progress.percent} active={!succeeded && !failed} />
        {/* 批2: 百分比读数——长任务需要可量化的进度感；排队中没有意义，不显示。 */}
        {!queued && <span class="task-percent">{Math.round(progress.percent)}%</span>}
      </div>
      {progress.detail != null && <p class="task-detail">{progress.detail}</p>}
      {failed && <p class="task-error">{progress.message}</p>}
      {cancellable && !queued && onCancel != null && (
        <button class="btn small danger" onClick={() => withRowBusy(progress.taskId, () => onCancel())} disabled={cancelBusy}>
          {cancelBusy ? '取消中…' : '取消任务'}
        </button>
      )}
      {queued && onCancel != null && (
        <button class="btn small ghost" onClick={() => withRowBusy(progress.taskId, () => onCancel())} disabled={cancelBusy}>
          {cancelBusy ? '取消中…' : '取消排队'}
        </button>
      )}
    </div>
  )
}

interface HistoryListProps {
  history: TaskRowInfo[]
  onRetry: (taskId: string) => void
  onCancel: (taskId: string) => void | Promise<void>
  onDelete: (taskId: string) => void | Promise<void>
  onClearFinished: () => void
  /** A2: open a finished task's note. */
  onOpenNote?: (lessonId: string) => void
  /** 声明批6: 复制失败诊断信息（用户在反馈表里自己粘贴）。 */
  onReportError?: (taskId: string) => void
}

function HistoryList({ history, onRetry, onCancel, onDelete, onClearFinished, onOpenNote, onReportError }: HistoryListProps): JSX.Element {
  // 批7 (P29): 筛选进 sessionStorage 快照（ui-state.ts）——切 tab 卸载重挂、
  //  平台往返整页重载后都恢复（此前一律回「全部」）。
  const [filter, setFilter] = useState<HistoryFilter>(initialFilter)
  const changeFilter = (next: HistoryFilter): void => {
    setFilter(next)
    savePersistedUi({ taskFilter: next })
  }
  const [confirmClear, setConfirmClear] = useState(false)
  const { busy: rowBusy, run: withRowBusy } = useRowBusy()
  if (history.length === 0) return <p class="msg">暂无任务</p>
  const visible = history.filter((row) => matchFilter(row, filter))
  const clearable = history.filter((row) => row.state === 'succeeded' || row.state === 'failed').length
  return (
    <div class="history-list">
      <div class="history-tools">
        <div class="filter-chips" role="group" aria-label="任务筛选">
          {FILTER_LABELS.map((f) => (
            <button key={f.id} class={`chip${filter === f.id ? ' active' : ''}`} onClick={() => changeFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        {clearable > 0 && (
          <button class="btn small ghost" onClick={() => setConfirmClear(true)}>
            清空记录
          </button>
        )}
      </div>
      <Dialog
        open={confirmClear}
        title={`清空 ${clearable} 条已结束的任务记录？`}
        message="只删除任务记录与其缓存文件，正在运行的任务不受影响；课程与笔记不会删除。"
        confirmLabel="清空"
        danger
        onConfirm={() => {
          setConfirmClear(false)
          onClearFinished()
        }}
        onCancel={() => setConfirmClear(false)}
      />
      {visible.length === 0 && <p class="msg">该筛选下暂无任务</p>}
      {visible.map((row) => {
        const meta = taskMetaLine(row)
        return (
          <div key={row.id} class="item history-row">
            {(() => {
              const { char, seal } = sealFor(row)
              return (
                <span class={`history-state seal-${seal}`} title={stageLabel(row.state, row.failed_stage)}>
                  {char}
                </span>
              )
            })()}
            <div class="history-label">
              {/* 批4 (T45): tooltip 必须是屏幕上被截断的那串人话——此前给的是平台
                  lesson_id，悬停一个被省略的「学位英语 · 第 12 讲…」会显示一串无意义 id。 */}
              <span class="history-lesson" title={taskLabel(row)}>
                {taskLabel(row)}
              </span>
              {meta != null && <span class="history-meta">{meta}</span>}
            </div>
            {/* 批7 (T48): 任务历史是应用里唯一没有「何时」的时间线（笔记库与追问
                记录都有）——created_at 一直在查，只是从没渲染。 */}
            {row.created_at != null && (
              <span class="history-time" title={formatStamp(row.created_at)}>
                {formatRelativeStamp(row.created_at)}
              </span>
            )}
            {row.error_message != null && (
              // A8 (plan 2026-09-13): the tooltip carries the same humanized
              // wording the row truncates — the raw message was unreachable
              // before (it lives on in «反馈这个错误» diagnostics).
              <span class="history-error" title={humanizeTaskError(row.error_message, row.error_kind)}>
                {humanizeTaskError(row.error_message, row.error_kind)}
              </span>
            )}
            {row.state === 'succeeded' && onOpenNote != null && (
              <button class="btn small" onClick={() => onOpenNote(row.lesson_id)} title="查看这节课的笔记">
                笔记
              </button>
            )}
            {/* P19 (plan 2026-10-18): pending 行的「启动」不再被 running 挡死——
                旧话术「队列忙碌，轮到它会自动开始」是谎称（崩溃残留行没有任何
                东西推进它，用户原话④）。main 的 runAsync 有前置校验，重复入队
                会被拒并原样提示；排队中的行点它会得到如实的「已在队列中」。 */}
            {row.state === 'pending' && (
              <button class="btn small" onClick={() => onRetry(row.id)} title="立即开始这个任务">
                启动
              </button>
            )}
            {row.state !== 'succeeded' && row.state !== 'failed' && (
              <button class="btn small danger" onClick={() => withRowBusy(row.id, onCancel)} disabled={rowBusy.has(row.id)} title="取消这个任务">
                取消
              </button>
            )}
            {row.state === 'failed' && (
              <button class="btn small" onClick={() => onRetry(row.id)} title="重新运行这个任务">
                重试
              </button>
            )}
            {/* 声明批6: 失败行就在用户最想吐槽的位置。按钮叫「反馈这个错误」——
                不叫「反馈」，因为笔记页的「反馈」是润色笔记，两件事。 */}
            {row.state === 'failed' && onReportError != null && (
              <button
                class="btn small ghost"
                data-testid="report-error"
                title="复制这次失败的诊断信息，粘贴到反馈表里"
                onClick={() => onReportError(row.id)}
              >
                反馈这个错误
              </button>
            )}
            {(row.state === 'succeeded' || row.state === 'failed') && (
              <button class="btn small ghost" title="删除这条记录" aria-label="删除这条记录" onClick={() => withRowBusy(row.id, onDelete)} disabled={rowBusy.has(row.id)}>
                <X size={13} strokeWidth={1.75} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
