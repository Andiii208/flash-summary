import { describe, expect, it, vi, beforeEach } from 'vitest'
import { useEffect } from 'preact/hooks'
import { act } from 'preact/test-utils'
import { useTasksDomain, type TasksDomain } from '../../src/renderer/hooks/use-tasks-domain'
import type { SeuSummaryBridge, TaskRowInfo } from '../../src/shared/bridge'
import { makeBridge, ok, page, TASK_ROWS } from '../helpers/fake-app-bridge'
import { mount } from '../helpers/preact'

/**
 * 批2 (plan 2026-10-18, P19/P20/P21): 任务域的排队口径。
 *
 * 用户原话④「排队转写好像是假的」的 UI 半边：卡死行让 running 永真之后，
 * 「重试」被 running 早退成静默无反应、「启动」被 disabled 挡住；首任务的
 * 进度卡又谎称「排队中（等待当前任务完成）」——什么都没有排在它前面。
 *
 * 批6 (P15): 幽灵选中前置——createAndRun 对「已确认不在课程目录里」的课时
 * 直接拒绝（主侧要到 fetching_course 阶段才报错，用户白等）。
 */

let api: TasksDomain | null = null
/** 批6 (P15): 用例可控的「课时已不在目录里」开关（树未加载完时 App 侧恒 false）。 */
let lessonGone = false

function Probe({ bridge }: { bridge: SeuSummaryBridge }): null {
  const domain = useTasksDomain(bridge, toast, {
    lessonRef: { current: 'l1' },
    currentLesson: 'l1',
    providers: {
      providers: [{ id: 'p', name: 'P', baseUrl: 'https://api.example.com/v1', hasKey: true }],
      bindings: [
        { capability: 'asr', providerId: 'p', model: 'm-asr' },
        { capability: 'multimodal', providerId: 'p', model: 'm-mm' }
      ]
    },
    goSettings: () => undefined,
    lessonGone: () => lessonGone
  })
  api = domain
  // 与 App 外壳同一条加载路径：globalHistory 是 countActive 的真值来源。
  useEffect(() => {
    void domain.loadGlobalHistory()
  }, [domain.loadGlobalHistory])
  return null
}

const toast = vi.fn()

function activeRow(id: string, lessonId: string): TaskRowInfo {
  return { id, lesson_id: lessonId, state: 'transcribing', failed_stage: null, error_message: null }
}

beforeEach(() => {
  TASK_ROWS.length = 0
  toast.mockClear()
  api = null
  lessonGone = false
})

async function mountDomain(): Promise<SeuSummaryBridge> {
  const bridge = makeBridge()
  mount(<Probe bridge={bridge} />)
  await vi.waitFor(() => {
    expect(api).not.toBeNull()
  })
  return bridge
}

describe('useTasksDomain · 批2 排队口径（P19/P20/P21）', () => {
  it('P19: running 时「重试」不再静默早退——照样发起 runAsync（main 校验后排队跟在当前任务后）', async () => {
    const bridge = await mountDomain()
    const runAsync = bridge.tasks.runAsync as ReturnType<typeof vi.fn>
    act(() => api!.setRunning(true))
    act(() => api!.retryTask('t1'))
    await vi.waitFor(() => {
      expect(runAsync).toHaveBeenCalledWith('t1')
    })
  })

  it('P21: 首任务不亮「排队中」卡——等首个 stage 事件，running 立即置真', async () => {
    const bridge = await mountDomain()
    const runAsync = bridge.tasks.runAsync as ReturnType<typeof vi.fn>
    act(() => api!.retryTask('t1'))
    await vi.waitFor(() => {
      expect(runAsync).toHaveBeenCalledWith('t1')
    })
    // 旧实现在这里 setProgress({ state:'pending', message:'排队中' })——对首任务
    // 是谎称（队列里没有别的任务在它前面），还顺带闪一个「取消排队」。
    expect(api!.progress).toBeNull()
    expect(api!.running).toBe(true)
    // 第一个 stage 事件到达才亮卡（main 的 runTask 出队即推）。
    act(() =>
      api!.setProgress({ taskId: 't1', state: 'transcribing', stage: 'transcribing', message: '转写中', percent: 42 })
    )
    expect(api!.progress?.state).toBe('transcribing')
  })

  it('P19/P20: runAsync 失败时只有首任务回滚 running；main 的拒绝话术原样透出', async () => {
    const bridge = await mountDomain()
    bridge.tasks.runAsync = vi.fn(async () => ({ ok: false as const, error: '该任务已在队列中' }))
    // 另一个任务真的在跑：重试入队被 main 拒了，也不能把别人的 running 清掉。
    act(() => api!.setRunning(true))
    act(() => api!.retryTask('t1'))
    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalled()
    })
    expect(api!.running).toBe(true)
    expect(toast).toHaveBeenCalledWith('该任务已在队列中', 'error')
  })

  it('P21: 首任务启动失败时 running 回滚（没有 stage 事件来救场）', async () => {
    const bridge = await mountDomain()
    bridge.tasks.runAsync = vi.fn(async () => ({ ok: false as const, error: '启动被拒' }))
    act(() => api!.retryTask('t1'))
    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalledWith('启动被拒', 'error')
    })
    expect(api!.running).toBe(false)
  })

  it('P20: 排队满座预检与 main 同一句话，数字用真实条数（不是写死的 3）', async () => {
    const bridge = await mountDomain()
    // 四条别的课时的活动行（B 站多P 导入就是这样：DB 行数 ≠ main 队列深度）——
    // renderer 预检用自己的视角说真话，句子与 main 的拒绝话术逐字一致。
    TASK_ROWS.push(activeRow('t1', 'lA'), activeRow('t2', 'lB'), activeRow('t3', 'lC'), activeRow('t4', 'lD'))
    bridge.tasks.list = vi.fn(async () => ok(page(TASK_ROWS)))
    await act(async () => {
      await api!.loadGlobalHistory()
    })
    act(() => api!.setRunning(true))
    act(() => api!.createAndRun())
    expect(toast).toHaveBeenCalledWith('已有 4 个任务在排队/运行，等一个完成再排吧', 'error')
  })

  it('P15: 幽灵选中前置——课时已确认不在课程目录里时不创建任务，入口就说清', async () => {
    const bridge = await mountDomain()
    const create = bridge.tasks.create as ReturnType<typeof vi.fn>
    // 恢复出的 currentLesson 已被 harvest 判「平台已删且无产物」删除：旧实现照常
    // 建任务，主侧要到 fetching_course 阶段才报错——用户白等一场。
    lessonGone = true
    act(() => api!.createAndRun())
    await vi.waitFor(() => {
      expect(toast).toHaveBeenCalled()
    })
    expect(create).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('不在课程目录中'), 'error')
  })
})
