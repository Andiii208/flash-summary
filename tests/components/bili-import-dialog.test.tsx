import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act } from 'preact/test-utils'
import { render } from 'preact'
import { BiliImportDialog } from '../../src/renderer/components/BiliImportDialog'
import { mount, click, input } from '../helpers/preact'
import { waitFor } from '../helpers/wait-for'
import type { SeuSummaryBridge } from '../../src/shared/bridge'

// 批7 (P30): 二维码编码器换成可操控的间谍——其余用例默认立即成功（与真实
// 库一致），P30 用例喂 reject 复现「渲染失败」这条罕见路径。被 mock 的只是
// 第三方图像编码器，登录/轮询/导入链路仍走真代码与 bridge 桩。
const qrEncode = vi.hoisted(() => ({ toDataURL: vi.fn() }))
vi.mock('qrcode', () => ({ default: qrEncode }))

beforeEach(() => {
  qrEncode.toDataURL.mockReset()
  qrEncode.toDataURL.mockResolvedValue('data:image/png;base64,QR')
})

const RESOLVE_PAYLOAD = {
  bvid: 'BV1GJ411x7h7',
  requestedPage: null,
  title: '线性代数全集',
  coverUrl: '',
  upMid: 5,
  pages: [
    { page: 1, cid: 1, part: 'P1 行列式', duration: 300 },
    { page: 2, cid: 2, part: 'P2 矩阵', duration: 420 }
  ]
}

/** Bridge stub covering only the bilibili surface the dialog touches. */
function makeBridge(overrides: Partial<Record<string, unknown>> = {}): SeuSummaryBridge {
  const bilibili = {
    login: vi.fn(async () => ({ ok: true, value: { qrUrl: 'https://passport.bilibili.com/qr?qrcode_key=K1' } })),
    loginStatus: vi.fn(async () => ({ ok: true, value: { status: 'confirmed' as const } })),
    logout: vi.fn(async () => ({ ok: true, value: { state: 'logged_out' as const } })),
    session: vi.fn(async () => ({ ok: true, value: { state: 'logged_out' as const, savedAt: null } })),
    resolve: vi.fn(async () => ({ ok: true, value: RESOLVE_PAYLOAD })),
    import: vi.fn(async (payload: { bvid: string; pages: number[] }) => ({
      ok: true,
      value: { courseId: `bili-${payload.bvid}`, lessonIds: payload.pages.map((p) => `bili-${payload.bvid}-P${p}`) }
    })),
    ...overrides
  }
  return { bilibili } as unknown as SeuSummaryBridge
}

interface DialogProps {
  bridge: SeuSummaryBridge
  open: boolean
  sessionState: 'logged_in' | 'logged_out' | null
  onSessionRefresh: () => void
  onLogout: () => void
  onImported: (courseId: string, lessonIds: string[]) => void
  onClose: () => void
  toast: (message: string, kind?: 'info' | 'error' | 'success') => void
}

function makeProps(bridge: SeuSummaryBridge, overrides: Partial<DialogProps> = {}): DialogProps {
  return {
    bridge,
    open: true,
    sessionState: 'logged_out',
    onSessionRefresh: vi.fn(),
    onLogout: vi.fn(),
    onImported: vi.fn(),
    onClose: vi.fn(),
    toast: vi.fn(),
    ...overrides
  }
}

/** Flush the async resolve chain inside act so Preact state updates land. */
async function flush(ticks = 3): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await Promise.resolve()
  })
}

async function resolveTo(props: DialogProps): Promise<HTMLElement> {
  const host = mount(<BiliImportDialog {...props} />)
  input(host.querySelector('.bili-row .qa-input'), 'https://www.bilibili.com/video/BV1GJ411x7h7')
  click([...host.querySelectorAll('button')].find((b) => b.textContent === '解析') ?? null)
  await flush()
  return host
}

describe('BiliImportDialog (批1 双源并列: first-class import dialog)', () => {
  it('closed renders nothing; open re-checks the session and starts blank', () => {
    const bridge = makeBridge()
    const onSessionRefresh = vi.fn()
    const closed = mount(<BiliImportDialog {...makeProps(bridge, { open: false, onSessionRefresh })} />)
    expect(closed.querySelector('.bili-dialog-card')).toBeNull()
    const host = mount(<BiliImportDialog {...makeProps(bridge, { onSessionRefresh })} />)
    expect(host.querySelector('[data-testid="bili-import-dialog"]')).not.toBeNull()
    expect(onSessionRefresh).toHaveBeenCalled()
    expect(host.querySelector('.bili-preview')).toBeNull()
    // The account row always shows the current state (settings/TopBar parity).
    expect(host.querySelector('[data-testid="bili-account-row"]')?.textContent).toContain('B站·未登录')
  })

  it('resolve fills the preview; every page chip is preselected when there are few', async () => {
    const host = await resolveTo(makeProps(makeBridge()))
    const chips = host.querySelectorAll('.bili-chip')
    expect(chips).toHaveLength(2)
    expect(chips[0]!.getAttribute('aria-pressed')).toBe('true')
    expect(chips[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('共 2 个分P')
  })

  it('import with a logged-in session calls through with the selected pages, then closes', async () => {
    const bridge = makeBridge()
    const onImported = vi.fn()
    const onClose = vi.fn()
    const props = makeProps(bridge, { sessionState: 'logged_in', onImported, onClose })
    const host = await resolveTo(props)
    // Deselect P2, import only P1 (chips are toggle buttons with aria-pressed).
    const chips = host.querySelectorAll('.bili-chip')
    expect(chips).toHaveLength(2)
    click(chips[1]!)
    expect(host.querySelectorAll('.bili-chip')[1]!.getAttribute('aria-pressed')).toBe('false')
    click(host.querySelector('.bili-import-btn'))
    await flush()
    expect(bridge.bilibili.import).toHaveBeenCalledWith({ bvid: 'BV1GJ411x7h7', pages: [1] })
    expect(onImported).toHaveBeenCalledWith('bili-BV1GJ411x7h7', ['bili-BV1GJ411x7h7-P1'])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('logged-out session routes the import through the QR login flow inside the dialog', async () => {
    const bridge = makeBridge()
    const host = await resolveTo(makeProps(bridge))
    click(host.querySelector('.bili-import-btn'))
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalled()
    // The QR area renders inside the dialog and polls (status line visible);
    // the <img> itself only appears once the QR encoder finishes rendering.
    expect(host.querySelector('.bili-qr')).not.toBeNull()
    expect(host.textContent).toContain('等待扫码')
  })

  it('批5 (P15): 扫码等待期间主按钮禁用并读「等待扫码…」，再点不会重新取码', async () => {
    const bridge = makeBridge({ loginStatus: vi.fn(async () => ({ ok: true, value: { status: 'waiting' as const } })) })
    const host = await resolveTo(makeProps(bridge))
    const main = (): HTMLButtonElement => host.querySelector('.bili-import-btn') as HTMLButtonElement
    expect(main().disabled).toBe(false)
    click(main())
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledOnce()
    expect(host.querySelector('.bili-qr')).not.toBeNull()
    // 等待扫码：按钮置灰 + busy 三件套的文案形态（省略号）。二维码渲染（QRCode
    // toDataURL）在 finally 之前，等它落地才算真的进相位。
    await waitFor(() => expect(main().textContent).toContain('等待扫码…'))
    expect(main().disabled).toBe(true)
    // 再点一次不能让 qrcodeKey 被重新取码覆写（手机上已扫的码会就此失效）。
    // 这里用原生事件派发（绕过 disabled 的激活抑制），量的正是 onImportClick 的同一守卫。
    click(main())
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledOnce()
    expect(host.querySelector('.bili-qr')).not.toBeNull()
  })

  // 批5 评审补口: 上面那例只喂了 'waiting'——禁用条件若把整个 qr 相位一起罩住，
  // 过期后就再没有入口重新取码，用户真的卡在等待扫码（状态行还让他去点那个
  // 已经点不动的按钮）。主进程在 expired 时就把 qrcodeKey 置空
  // （app-context.ts 的 `else if (poll.status === 'expired') bilibiliQr = null`），
  // 此后轮询只会回 'inactive'——两个子态都要恢复可点。
  it('批5 (P15) 补口: 二维码过期/失效后主按钮恢复可点，点它重新取码', async () => {
    const loginStatus = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, value: { status: 'expired' as const } })
      .mockResolvedValueOnce({ ok: true, value: { status: 'inactive' as const } })
      .mockResolvedValue({ ok: true, value: { status: 'waiting' as const } })
    const bridge = makeBridge({ loginStatus })
    const host = await resolveTo(makeProps(bridge))
    const main = (): HTMLButtonElement => host.querySelector('.bili-import-btn') as HTMLButtonElement
    click(main())
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledOnce()
    // 首个轮询 tick 之前：新码的等待窗口，按钮禁用读「等待扫码…」。
    await waitFor(() => expect(main().textContent).toContain('等待扫码…'))
    expect(main().disabled).toBe(true)
    // expired：按钮放回可点、文案回「扫码登录后导入」——状态行让用户点的就是它。
    await waitFor(() => expect(main().disabled).toBe(false))
    expect(host.querySelector('.bili-qr-status')?.textContent).toBe('二维码已过期，请重新点击「扫码登录」')
    expect(main().textContent).toBe('扫码登录后导入')
    // 稳态 inactive（同一张死码，主进程此后一直回这个）：状态行换成短句，按钮仍可点。
    // 文案取全等——「请重新点击」是过期那句的子串，用 contains 量不到这一支。
    await waitFor(() => expect(host.querySelector('.bili-qr-status')?.textContent).toBe('请重新点击「扫码登录」'))
    expect(main().disabled).toBe(false)
    expect(main().textContent).toBe('扫码登录后导入')
    // 点它 = 重新取码（这正是恢复动作），新码立刻回到等待子态（不等下一个 tick）。
    click(main())
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(main().textContent).toContain('等待扫码…'))
    expect(main().disabled).toBe(true)
  })

  it('a failed resolve surfaces the error as a toast and no preview appears', async () => {
    const bridge = makeBridge({ resolve: vi.fn(async () => ({ ok: false, error: '该视频为付费内容，不支持导入' })) })
    const toast = vi.fn()
    const host = await resolveTo(makeProps(bridge, { toast }))
    expect(host.querySelector('.bili-preview')).toBeNull()
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('付费'), 'error')
  })

  it('logged-in account row offers logout through the app handler', async () => {
    const bridge = makeBridge()
    const onLogout = vi.fn()
    const host = mount(<BiliImportDialog {...makeProps(bridge, { sessionState: 'logged_in', onLogout })} />)
    expect(host.querySelector('[data-testid="bili-account-row"]')?.textContent).toContain('B站·已登录')
    click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '退出登录') ?? null)
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('Escape closes the dialog (same convention as the other modals)', () => {
    const bridge = makeBridge()
    const onClose = vi.fn()
    mount(<BiliImportDialog {...makeProps(bridge, { onClose })} />)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('健康巡查 2026-09-12: the QR poll interval survives parent re-renders (progress streaming)', async () => {
    // Regression: the polling effect had no deps array, so every parent
    // re-render tore down and recreated the 2s interval — and App re-renders
    // more often than that while a task streams progress. The QR flow starved
    // at «等待扫码…» forever.
    vi.useFakeTimers()
    try {
      const bridge = makeBridge({ loginStatus: vi.fn(async () => ({ ok: true, value: { status: 'waiting' as const } })) })
      const host = await resolveTo(makeProps(bridge))
      click(host.querySelector('.bili-import-btn'))
      await flush()
      expect(host.querySelector('.bili-qr')).not.toBeNull()
      const loginStatus = bridge.bilibili.loginStatus as ReturnType<typeof vi.fn>
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000)
      })
      expect(loginStatus).toHaveBeenCalled()
      const afterFirst = loginStatus.mock.calls.length
      // Simulate the App progress loop: frequent re-renders of the same
      // dialog instance with fresh prop identities. The interval must keep
      // ticking across them.
      for (let round = 0; round < 5; round++) {
        act(() => {
          render(<BiliImportDialog {...makeProps(bridge)} />, host)
        })
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1_000)
        })
      }
      // 5s of elapsed time across 5 re-renders → at least two more polls.
      expect(loginStatus.mock.calls.length).toBeGreaterThan(afterFirst + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('健康巡查 2026-09-12 批5: the resolve button reads 解析中… while resolving', async () => {
    let release: (value: unknown) => void = () => undefined
    const gate = new Promise((r) => {
      release = r
    })
    const bridge = makeBridge({
      resolve: vi.fn(async () => {
        await gate
        return { ok: true, value: RESOLVE_PAYLOAD }
      })
    })
    const host = mount(<BiliImportDialog {...makeProps(bridge)} />)
    input(host.querySelector('.bili-row .qa-input'), 'https://www.bilibili.com/video/BV1GJ411x7h7')
    click([...host.querySelectorAll('button')].find((b) => b.textContent === '解析') ?? null)
    await flush()
    const resolving = [...host.querySelectorAll('button')].find((b) => b.textContent === '解析中…') as HTMLButtonElement | undefined
    expect(resolving).not.toBeNull()
    expect(resolving!.disabled).toBe(true)
    await act(async () => {
      release(undefined)
      await Promise.resolve()
    })
    await flush()
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === '解析')).toBe(true)
  })

  it('批4: 扫码登录在途时主按钮读「登录中…」且 disabled（busyKind 覆盖登录，连点不出第二个 IPC）', async () => {
    let release: (value: unknown) => void = () => undefined
    const gate = new Promise((r) => {
      release = r
    })
    const bridge = makeBridge({
      login: vi.fn(async () => {
        await gate
        return { ok: true, value: { qrUrl: 'https://passport.bilibili.com/qr?qrcode_key=K1' } }
      })
    })
    const host = await resolveTo(makeProps(bridge))
    click(host.querySelector('.bili-import-btn'))
    await flush()
    // busyKind === 'login'：按钮文案换「登录中…」并置灰（此前只有 busy 无 kind，
    // 登录在途时按钮仍读「扫码登录后导入」，违反 AGENTS.md busy 约定）。
    const loginBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === '登录中…') as HTMLButtonElement | undefined
    expect(loginBtn).not.toBeNull()
    expect(loginBtn!.disabled).toBe(true)
    // in-flight 守卫：busy 期间再点不会发出第二个 login IPC。
    click(host.querySelector('.bili-import-btn'))
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledTimes(1)
    await act(async () => {
      release(undefined)
      await Promise.resolve()
    })
    await flush()
    // IPC 落定后恢复可读标签（QR 编码随后异步完成，等 busy 清除而不是拍时长）。
    await waitFor(() => {
      expect([...host.querySelectorAll('button')].some((b) => b.textContent === '扫码登录后导入')).toBe(true)
    })
  })
})

/**
 * 批6 (H21/H30, plan 2026-09-28): B站导入对话框的两个洞口。
 *  ① resolve/doImport 的 setBusy(false) 没有 try/finally——IPC reject 时 busy
 *     永真（按钮永远「解析中…」+disabled，只能关掉对话框重开）；
 *  ② overlay 背衬点击在在途时也会关窗——导入/登录半途而废（pendingPages 与轮询
 *     effect 一起没），且 open 复位不含 busy，重开时主按钮停在「登录中…」。
 */
describe('BiliImportDialog 批6 H21: busy 兜底与背衬守卫', () => {
  it('resolve 被 reject 后按钮恢复可点（不再「解析中…」锁死）', async () => {
    const bridge = makeBridge({ resolve: vi.fn(async () => ({ ok: false, error: '解析失败：网络错误' })) })
    const toast = vi.fn()
    const props = makeProps(bridge, { toast })
    const host = mount(<BiliImportDialog {...props} />)
    const parseBtn = (): HTMLButtonElement | null =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === '解析' || b.textContent === '解析中…') ?? null
    input(host.querySelector('.bili-row .qa-input'), 'BV1GJ411x7h7')
    click(parseBtn())
    await flush()
    await waitFor(() => expect(toast).toHaveBeenCalled())
    // 拒绝之后 finally 解锁：文案回到「解析」、按钮可点，用户能重试
    expect(parseBtn()?.textContent).toBe('解析')
    expect(parseBtn()?.disabled).toBe(false)
  })

  it('import 被 reject 后主按钮恢复可点（不锁死）', async () => {
    const bridge = makeBridge({ import: vi.fn(async () => ({ ok: false, error: '导入失败' })) })
    const toast = vi.fn()
    const props = makeProps(bridge, { sessionState: 'logged_in', toast })
    const host = await resolveTo(props)
    const mainBtn = (): HTMLButtonElement | null =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === '导入并生成笔记' || b.textContent === '导入中…') ?? null
    click(mainBtn())
    await flush()
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(mainBtn()?.textContent).toBe('导入并生成笔记')
    expect(mainBtn()?.disabled).toBe(false)
  })

  it('扫码登录在途中关闭再重开：busy 复位，主按钮不停在「登录中…」', async () => {
    const gate: { settle?: () => void } = {}
    const bridge = makeBridge({
      login: vi.fn(
        () =>
          new Promise((resolve) => {
            gate.settle = () => resolve({ ok: true, value: { qrUrl: 'https://passport.bilibili.com/qr?qrcode_key=K1' } })
          })
      )
    })
    const props = makeProps(bridge)
    const host = document.createElement('div')
    document.body.appendChild(host)
    act(() => {
      render(<BiliImportDialog {...props} open />, host)
    })
    input(host.querySelector('.bili-row .qa-input'), 'https://www.bilibili.com/video/BV1GJ411x7h7')
    click([...host.querySelectorAll('button')].find((b) => b.textContent === '解析') ?? null)
    await flush()
    // 主按钮进入登录在途（挂着）
    click([...host.querySelectorAll('button')].find((b) => b.textContent === '扫码登录后导入') ?? null)
    await flush()
    const busyLabel = (): string | null =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.classList.contains('bili-import-btn'))?.textContent ?? null
    expect(busyLabel()).toBe('登录中…')
    // 关闭（卸载内容）再重开——open 复位把 busy 三件套一起清掉
    await act(async () => {
      render(<BiliImportDialog {...props} open={false} />, host)
    })
    await act(async () => {
      render(<BiliImportDialog {...props} open />, host)
    })
    // 重开后是全新解析面：主按钮回到可点的「扫码登录后导入」（没有 preview 时它本就
    // disabled——这里断言的是文案不再是「登录中…」，即 busy 没有跨开合残留）
    expect(busyLabel()).toBe('扫码登录后导入')
    gate.settle?.()
    await flush()
  })

  it('导入在途时点 overlay 背衬不关窗', async () => {
    const gate: { settle?: () => void } = {}
    const bridge = makeBridge({
      import: vi.fn(
        () =>
          new Promise((resolve) => {
            gate.settle = () => resolve({ ok: true, value: { courseId: 'bili-x', lessonIds: ['bili-x-P1'] } })
          })
      )
    })
    const onClose = vi.fn()
    const props = makeProps(bridge, { sessionState: 'logged_in', onClose })
    const host = await resolveTo(props)
    click(Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === '导入并生成笔记') ?? null)
    await flush()
    // 背衬（overlay 自身）被点中——在途时必须挡住
    const overlay = host.querySelector('.bili-dialog-overlay')!
    await act(async () => {
      overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    gate.settle?.()
    await flush()
    // 落定后对话框自己关（onImported 的正常收尾），背衬守卫随之解除
    expect(onClose).toHaveBeenCalled()
  })
})

/**
 * 批7 (P28/P30, plan 2026-10-18-ux-audit-remediation)：扫码等待期的冻结态与
 * 二维码渲染失败的死胡同。
 *
 * P28 根因：登录相位 qr 下预览/分P 选择区未禁用也未隐藏——「待导入集合」
 * pendingPages 在点击那一刻冻结，「可见选择态 preview.selected」却是另一份
 * 真相，晚到的编辑不进 pending：用户看着选了 A、实际导了 B。
 * P30 根因：QRCode.toDataURL 的 catch 只改一行状态文案、未提供任何可扫描的
 * 替代物，轮询却继续；重新取码只能靠关窗重开（open 复位会清掉已选分P）。
 */
describe('BiliImportDialog 批7 P28: 扫码等待期选择区冻结', () => {
  // 6 个分P → 越过 manyPages 阈值（>5），全选/清空工具行才会渲染。
  const MANY_PAGES = {
    bvid: 'BV1GJ411x7h7',
    requestedPage: null,
    title: '线性代数全集',
    coverUrl: '',
    upMid: 5,
    pages: Array.from({ length: 6 }, (_, i) => ({ page: i + 1, cid: i + 1, part: `P${i + 1} 第${i + 1}讲`, duration: 300 }))
  }

  it('等待扫码期间分P chip 与全选/清空禁用（不隐藏——布局稳定、选择仍看得见）', async () => {
    const bridge = makeBridge({
      resolve: vi.fn(async () => ({ ok: true, value: MANY_PAGES })),
      loginStatus: vi.fn(async () => ({ ok: true, value: { status: 'waiting' as const } }))
    })
    const host = await resolveTo(makeProps(bridge))
    expect(host.querySelectorAll('.bili-chip')).toHaveLength(6)
    const main = (): HTMLButtonElement => host.querySelector('.bili-import-btn') as HTMLButtonElement
    click(main())
    await flush()
    await waitFor(() => expect(main().textContent).toContain('等待扫码…'))
    expect(main().disabled).toBe(true)
    // 冻结：chip 与工具行按钮全禁用，但一个都没少（隐藏会改动布局）
    const chips = [...host.querySelectorAll<HTMLButtonElement>('.bili-chip')]
    expect(chips).toHaveLength(6)
    expect(chips.every((c) => c.disabled)).toBe(true)
    const tools = [...host.querySelectorAll<HTMLButtonElement>('.bili-pages-tools button')]
    expect(tools.map((b) => b.textContent)).toEqual(['全选', '清空'])
    expect(tools.every((b) => b.disabled)).toBe(true)
    // 原生事件派发绕过 disabled 的激活抑制——量的正是 chip 的同一 onClick：
    // 冻结期编辑必须被忽略（否则「看着选了 A、实际导了 B」）。
    chips[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flush()
    expect(host.querySelectorAll('.bili-chip')[0]!.getAttribute('aria-pressed')).toBe('true')
    tools[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flush()
    expect(host.querySelector('.bili-selected-note')?.textContent).toContain('已选 1/6')
  })

  it('二维码过期/失效后选择区解冻（点主按钮会按当前选择重新冻结再取码）', async () => {
    const loginStatus = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, value: { status: 'expired' as const } })
      .mockResolvedValue({ ok: true, value: { status: 'waiting' as const } })
    const bridge = makeBridge({
      resolve: vi.fn(async () => ({ ok: true, value: MANY_PAGES })),
      loginStatus
    })
    const host = await resolveTo(makeProps(bridge))
    const main = (): HTMLButtonElement => host.querySelector('.bili-import-btn') as HTMLButtonElement
    click(main())
    await flush()
    await waitFor(() => expect(main().textContent).toContain('等待扫码…'))
    // expired：主按钮与选择区一起放回可编辑（恢复动作的入口）
    await waitFor(() => expect(main().disabled).toBe(false))
    expect([...host.querySelectorAll<HTMLButtonElement>('.bili-chip')].every((c) => c.disabled)).toBe(false)
    expect([...host.querySelectorAll<HTMLButtonElement>('.bili-pages-tools button')].every((b) => b.disabled)).toBe(false)
    // 解冻后编辑真的能改选择（与冻结期对照）
    const chips = [...host.querySelectorAll<HTMLButtonElement>('.bili-chip')]
    chips[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flush()
    expect(host.querySelectorAll('.bili-chip')[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.bili-selected-note')?.textContent).toContain('已选 2/6')
  })
})

describe('BiliImportDialog 批7 P30: 二维码渲染失败的兜底', () => {
  it('渲染失败给出 qrUrl 链接文本 + 「重新获取二维码」，重取即重走取码流程', async () => {
    qrEncode.toDataURL.mockRejectedValueOnce(new Error('canvas unavailable'))
    const bridge = makeBridge()
    const host = await resolveTo(makeProps(bridge))
    click(host.querySelector('.bili-import-btn'))
    await flush()
    await waitFor(() => expect(host.querySelector('[data-testid="bili-qr-fallback"]')).not.toBeNull())
    // 没有图，但有链接文本（选中即复制）与状态行如实说明
    expect(host.querySelector('.bili-qr img')).toBeNull()
    expect(host.querySelector('[data-testid="bili-qr-url"]')?.textContent).toBe('https://passport.bilibili.com/qr?qrcode_key=K1')
    expect(host.querySelector('.bili-qr-status')?.textContent).toContain('二维码图片渲染失败')
    expect(host.querySelector('.bili-qr-hint')?.textContent).toContain('链接与登录轮询仍然有效')
    // 轮询没有停：主按钮仍读「等待扫码…」+ 禁用（等待支不变）
    const main = (): HTMLButtonElement => host.querySelector('.bili-import-btn') as HTMLButtonElement
    expect(main().textContent).toContain('等待扫码…')
    expect(main().disabled).toBe(true)
    // 「重新获取二维码」= 重走 startLoginFlow（busy 三件套：获取中… + disabled）
    const retry = (): HTMLButtonElement => host.querySelector('.bili-qr-fallback button') as HTMLButtonElement
    expect(retry().textContent).toBe('重新获取二维码')
    click(retry())
    await flush()
    expect(bridge.bilibili.login).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(host.querySelector('.bili-qr img')).not.toBeNull())
    // 新码渲染成功：兜底区撤下，回到正常扫码态
    expect(host.querySelector('[data-testid="bili-qr-fallback"]')).toBeNull()
    expect(host.querySelector('.bili-qr-hint')?.textContent).toContain('扫一扫')
  })
})
