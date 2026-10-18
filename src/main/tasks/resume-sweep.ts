/**
 * 批2 (plan 2026-10-18, P18 · D1=A「诚实失败 + 重试」): 启动恢复 sweep。
 *
 * SerialTaskQueue 是进程内存态、任务行是唯一持久化状态，而两者在启动时
 * 原本没有任何同步点：链式推进只挂在运行中任务的成功回调上（ipc.ts 的
 * chainNextBiliTask），崩溃 / 重启 / 自动更新退出即装（autoInstallOnAppQuit）
 * 之后都不会触发——DB 里的非终态行永远停着，UI 照显「排队中」，自动推进
 * 永远不会发生（用户原话④「排队转写好像是假的」的根因）。
 *
 * D1=A：启动即把这些行标记为失败，UI 如实提供「重试」——不做无人值守自动
 * 续跑（ASR/API 计费，个人工具里默认花用户的钱不可接受）。
 *
 * 「重试不丢进度」的前提（方案二轮修订补）：resumeDecisionFor 只在
 * `state === 'failed' && failed_stage != null` 时才走 resolveResumeStage
 * 降级续跑，所以这里必须用 markFailed(id, 当前 stage, …) 把行正在跑的
 * stage **原样**写进 failed_stage——否则重试一律从 fetching_course 从头
 * 下载。降级后的逐 stage 复用口径见 resume.ts 的 degrade：已下载的视频流
 * 完整（streamComplete）、已提取的音频文件在（existsSync）、B 站字幕快路径
 * 标记都会复用；缺失或过期才降到生产它的 stage 重跑。
 *
 * 'pending' 行没有阶段可写（failed_stage 的 CHECK 约束也不接受 'pending'），
 * stage 传 NULL——它本就什么都没跑，重试从 fetching_course 开始是正确的。
 *
 * 纯函数（db + 文案入参），返回被扫的 task id 供日志（只有 id，没有 URL）。
 * 调用时机 = 启动时队列必为空（进程刚起），因此不存在「跳过正在跑的行」
 * 的分支；createContext 的启动序列负责 try/catch 兜底（清扫不许 brick 启动）。
 */
import type { Db } from '../db/open'
import { TaskRepository } from './queue'
import { PIPELINE_STAGES, type Stage } from './stages'

/**
 * 崩溃残留行的失败原因——用户可见（任务历史行与 tooltip 原样展示，
 * humanizeTaskError 对它是透传）。不谎称「已取消」：这是中断，不是用户取消。
 */
export const INTERRUPTED_REASON =
  '上一次运行被中断（应用重启或异常退出）——点「重试」继续；产物缺失或过期时自动从更早阶段重跑'

interface NonTerminalRow {
  id: string
  state: string
}

/** Mark every non-terminal task row failed, keeping its current stage as the
 *  resume point (P18/D1=A). Returns the swept task ids (log evidence only). */
export function sweepInterruptedTasks(db: Db, reason: string = INTERRUPTED_REASON): string[] {
  const rows = db
    .prepare("SELECT id, state FROM tasks WHERE state NOT IN ('succeeded', 'failed')")
    .all() as NonTerminalRow[]
  const repo = new TaskRepository(db)
  // One transaction: a half-swept db (some rows failed, some still stuck) is
  // exactly the split-brain this function exists to prevent.
  const sweep = db.transaction((): string[] =>
    rows.map((row) => {
      const stage = PIPELINE_STAGES.includes(row.state as Stage) ? (row.state as Stage) : null
      repo.markFailed(row.id, stage, reason)
      return row.id
    })
  )
  return sweep()
}
