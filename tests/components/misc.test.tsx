import { describe, expect, it, vi } from 'vitest'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { ToastArea, type ToastItem } from '../../src/renderer/components/ToastArea'
import { ProgressBar } from '../../src/renderer/components/ProgressBar'
import { EmptyState } from '../../src/renderer/components/EmptyState'
import { WelcomeGuide } from '../../src/renderer/components/WelcomeGuide'
import { ProviderPanel } from '../../src/renderer/components/ProviderPanel'
import { SettingsPanel } from '../../src/renderer/components/SettingsPanel'
import { TopBar } from '../../src/renderer/components/TopBar'
import { ManualAdd } from '../../src/renderer/components/ManualAdd'
import { useToasts, mergeToast } from '../../src/renderer/hooks/use-toasts'
import { Dialog } from '../../src/renderer/ui/Dialog'
import { mount, click, input } from '../helpers/preact'

describe('ToastArea', () => {
  it('renders toasts with their kind class', () => {
    const host = mount(<ToastArea toasts={[{ id: 1, message: '成功', kind: 'success' }, { id: 2, message: '出错', kind: 'error' }]} />)
    const toasts = host.querySelectorAll('.toast')
    expect(toasts).toHaveLength(2)
    expect(toasts[0]!.classList.contains('toast-success')).toBe(true)
    expect(toasts[1]!.classList.contains('toast-error')).toBe(true)
  })
})

describe('ProgressBar', () => {
  it('maps percent to width and aria values', () => {
    const host = mount(<ProgressBar percent={42} active />)
    const bar = host.querySelector<HTMLElement>('.progress-bar')
    expect(bar?.style.width).toBe('42%')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42')
    expect(host.querySelector('.progress.active')).not.toBeNull()
  })

  it('clamps percent out of range', () => {
    const host = mount(<ProgressBar percent={150} active={false} />)
    expect((host.querySelector<HTMLElement>('.progress-bar')?.style.width)).toBe('100%')
  })

  it('批2: 0% active renders the indeterminate slider instead of a frozen empty slot', () => {
    const starting = mount(<ProgressBar percent={0} active />)
    expect(starting.querySelector('.progress.indeterminate')).not.toBeNull()
    // A real percent keeps the determinate width (no indeterminate class).
    const midRun = mount(<ProgressBar percent={35} active />)
    expect(midRun.querySelector('.progress.indeterminate')).toBeNull()
    const idle = mount(<ProgressBar percent={0} active={false} />)
    expect(idle.querySelector('.progress.indeterminate')).toBeNull()
  })
})

describe('EmptyState', () => {
  it('renders title/hint and fires the action', () => {
    const onAction = vi.fn()
    const host = mount(<EmptyState title="空" hint="提示" actionLabel="去配置" onAction={onAction} />)
    expect(host.textContent).toContain('空')
    expect(host.textContent).toContain('提示')
    click(host.querySelector('button'))
    expect(onAction).toHaveBeenCalledOnce()
  })
})

describe('WelcomeGuide (批1 双源并列: two parallel source paths)', () => {
  it('shows the three onboarding steps; step 1 offers BOTH sources', () => {
    const onLogin = vi.fn()
    const onOpenBili = vi.fn()
    const onSettings = vi.fn()
    const host = mount(<WelcomeGuide onLogin={onLogin} onOpenBili={onOpenBili} onOpenSettings={onSettings} />)
    const steps = host.querySelectorAll('.guide-steps li')
    expect(steps).toHaveLength(3)
    expect(steps[0]!.textContent).toContain('东大云课堂 / B站')
    const buttons = host.querySelectorAll('button')
    expect(buttons[0]!.textContent).toBe('登录东大云课堂')
    expect(buttons[1]!.textContent).toBe('导入 B站视频')
    click(buttons[0])
    expect(onLogin).toHaveBeenCalledOnce()
    click(buttons[1])
    expect(onOpenBili).toHaveBeenCalledOnce()
    click(buttons[2])
    expect(onSettings).toHaveBeenCalledOnce()
  })

  it('disables the login action while a login is in flight', () => {
    const onLogin = vi.fn()
    const host = mount(<WelcomeGuide onLogin={onLogin} onOpenBili={() => undefined} onOpenSettings={() => undefined} busy />)
    const loginButton = host.querySelector<HTMLButtonElement>('.empty-actions button.primary')
    expect(loginButton?.disabled).toBe(true)
    expect(host.textContent).toContain('登录中…')
    click(loginButton)
    expect(onLogin).not.toHaveBeenCalled()
  })
})

describe('TopBar (批1 双源并列: two parallel session badges)', () => {
  const baseProps = {
    biliSession: 'logged_out' as const,
    busy: false,
    running: false,
    onLogout: () => undefined,
    onOpenBili: () => undefined,
    onOpenTasks: () => undefined,
    onHome: () => undefined,
    breadcrumb: null,
    onClearLesson: () => undefined
  }

  it('logged-out SEU badge click fires onLogin (the badge IS the login affordance)', () => {
    const onLogin = vi.fn()
    const host = mount(<TopBar session="logged_out" {...baseProps} onLogin={onLogin} />)
    expect(host.querySelector('[data-testid="session-badge"]')?.textContent).toContain('东大·未登录')
    click(host.querySelector('[data-testid="session-badge"]'))
    expect(onLogin).toHaveBeenCalledOnce()
  })

  it('B站 badge renders in parallel and click opens the import dialog', () => {
    const onOpenBili = vi.fn()
    const host = mount(<TopBar session="logged_out" {...baseProps} onLogin={() => undefined} onOpenBili={onOpenBili} />)
    const bili = host.querySelector('[data-testid="bili-session-badge"]')
    expect(bili).not.toBeNull()
    expect(bili?.textContent).toContain('B站·未登录')
    expect(bili?.className).toContain('logged_out')
    click(bili)
    expect(onOpenBili).toHaveBeenCalledOnce()
  })

  it('logged-in B站 session flips the badge class and label', () => {
    const host = mount(<TopBar session="logged_out" {...baseProps} biliSession="logged_in" onLogin={() => undefined} />)
    const bili = host.querySelector('[data-testid="bili-session-badge"]')
    expect(bili?.className).toContain('logged_in')
    expect(bili?.textContent).toContain('B站·已登录')
  })

  it('批2: the running pill is a button that jumps to the tasks view', () => {
    const onOpenTasks = vi.fn()
    const host = mount(<TopBar session="logged_out" {...baseProps} running onOpenTasks={onOpenTasks} onLogin={() => undefined} />)
    const pill = host.querySelector('[data-testid="running-pill"]')
    expect(pill?.tagName).toBe('BUTTON')
    click(pill)
    expect(onOpenTasks).toHaveBeenCalledOnce()
  })

  it('brand click fires onHome (批A: back to the start view)', () => {
    const onHome = vi.fn()
    const host = mount(<TopBar session="logged_out" {...baseProps} onLogin={() => undefined} onHome={onHome} />)
    click(host.querySelector('.brand'))
    expect(onHome).toHaveBeenCalledOnce()
  })

  it('shows the course/lesson breadcrumb and clears the lesson from the course crumb (批A)', () => {
    const onClearLesson = vi.fn()
    const host = mount(
      <TopBar
        session="logged_in"
        {...baseProps}
        biliSession="logged_in"
        onLogin={() => undefined}
        breadcrumb={{ courseName: '数据结构', lessonTitle: '第4讲' }}
        onClearLesson={onClearLesson}
      />
    )
    expect(host.querySelector('.crumb-current')?.textContent).toBe('第4讲')
    click(host.querySelector('.crumb'))
    expect(onClearLesson).toHaveBeenCalledOnce()
  })

  it('logged-in SEU badge click opens the logout confirmation; logout fires only on confirm (批4 C4)', () => {
    const onLogout = vi.fn()
    const host = mount(<TopBar session="logged_in" {...baseProps} onLogin={() => undefined} onLogout={onLogout} />)
    expect(host.querySelector('.session-badge.logged_in')?.textContent).toContain('东大·已登录')
    click(host.querySelector('[data-testid="session-badge"]'))
    // The dialog must appear first; logout fires only on confirm.
    expect(host.querySelector('.dialog')).not.toBeNull()
    expect(onLogout).not.toHaveBeenCalled()
    const confirm = Array.from(host.querySelectorAll('.dialog-actions button')).find((b) => b.textContent === '退出')
    click(confirm ?? null)
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('批2: the logout dialog renders OUTSIDE <header> — the topbar backdrop-filter would flatten the fixed backdrop into a strip (顶对齐+黑栏根因)', () => {
    const host = mount(<TopBar session="logged_in" {...baseProps} onLogin={() => undefined} onLogout={() => undefined} />)
    click(host.querySelector('[data-testid="session-badge"]'))
    const backdrop = host.querySelector('.dialog-backdrop')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.parentElement?.tagName.toLowerCase()).not.toBe('header')
    expect(host.querySelector('header .dialog-backdrop')).toBeNull()
  })

  it('marks an expired session; the badge click offers re-login, not logout', () => {
    const onLogin = vi.fn()
    const host = mount(<TopBar session="expired" {...baseProps} onLogin={onLogin} />)
    expect(host.querySelector('.session-badge.expired')?.textContent).toContain('东大·已过期')
    click(host.querySelector('[data-testid="session-badge"]'))
    expect(onLogin).toHaveBeenCalledOnce()
    expect(host.querySelector('.dialog')).toBeNull()
  })
})

describe('ProviderPanel (capability model inputs)', () => {
  it('ProviderPanel saves one model PER capability from per-field inputs (2026-09-05 批4)', () => {
    const onSave = vi.fn(async () => true)
    const host = mount(<ProviderPanel providers={null} busy={false} onSave={onSave} onRemove={() => undefined} />)
    // 两个能力都勾上（P25 收敛后只有 asr / multimodal）；per-capability 模型输入框随勾选态出现。
    const boxes = host.querySelectorAll('.capability-check input[type="checkbox"]')
    expect(boxes).toHaveLength(2)
    for (const box of boxes) if (!(box as HTMLInputElement).checked) click(box)
    const modelInput = (label: string): HTMLInputElement => host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
    // 批4 (P8/D4, 2026-09-20 Andiii 订正): ASR 提示只推荐小米 MiMo——原句把
    // whisper-1 与小米并列，用户可见文案里不再出现 OpenAI 的语音模型示例。
    expect(modelInput('ASR 转写模型')!.placeholder).toContain('mimo-v2.5-asr')
    expect(modelInput('ASR 转写模型')!.value).toBe('')
    expect(modelInput('多模态总结模型')!.value).toBe('gpt-4o')
    input(modelInput('ASR 转写模型'), 'whisper-1')
    input(host.querySelector('input[type="password"]') as HTMLInputElement, 'sk-test')
    const submit = Array.from(host.querySelectorAll('button')).find((b) => b.textContent!.includes('保存并绑定'))
    expect(submit?.textContent).toContain('2 项能力')
    click(submit ?? null)
    expect(onSave).toHaveBeenCalledWith({
      name: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test',
      capabilities: ['asr', 'multimodal'],
      models: { asr: 'whisper-1', multimodal: 'gpt-4o' }
    })
  })

  it('ProviderPanel blocks save until every bound capability has a model (2026-09-05 批4)', () => {
    const onSave = vi.fn(async () => true)
    const host = mount(<ProviderPanel providers={null} busy={false} onSave={onSave} onRemove={() => undefined} />)
    // Default state: ASR checked with an EMPTY model on purpose — the trap
    // this redesign removes; save must stay disabled until it is filled.
    const submit = Array.from(host.querySelectorAll('button')).find((b) => b.textContent!.includes('保存并绑定')) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    input(host.querySelector('input[aria-label="ASR 转写模型"]') as HTMLInputElement, 'mimo-v2.5-asr')
    expect(submit.disabled).toBe(true) // still no API key for a first provider
    input(host.querySelector('input[type="password"]') as HTMLInputElement, 'sk-test')
    expect(submit.disabled).toBe(false)
    click(submit)
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('ProviderPanel disables «测试连接» until the API key is filled (P7)', () => {
    const onTest = vi.fn()
    const host = mount(<ProviderPanel providers={null} busy={false} onSave={async () => true} onRemove={() => undefined} onTest={onTest} />)
    const test = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '测试连接') as HTMLButtonElement
    expect(test.disabled).toBe(true)
    input(host.querySelector('input[type="password"]') as HTMLInputElement, 'sk-test')
    input(host.querySelector('input[aria-label="ASR 转写模型"]') as HTMLInputElement, 'mimo-v2.5-asr')
    expect(test.disabled).toBe(false)
    click(test)
    expect(onTest).toHaveBeenCalledWith({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'mimo-v2.5-asr' })
  })

  it('ProviderPanel edit refills identity + per-capability bindings in place (2026-09-05 批4)', () => {
    const onSave = vi.fn(async () => true)
    const providers = {
      providers: [{ id: 'p1', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', hasKey: true }],
      bindings: [{ capability: 'asr', providerId: 'p1', model: 'mimo-v2.5-asr' }]
    }
    const host = mount(<ProviderPanel providers={providers} busy={false} onSave={onSave} onRemove={() => undefined} />)
    // The list leads; the form is collapsed until «编辑».
    expect(host.querySelector('.provider-row .provider-row-name')?.textContent).toContain('DeepSeek')
    expect(host.querySelector('.provider-row-bindings')?.textContent).toContain('ASR 转写: mimo-v2.5-asr')
    const details = host.querySelector('details.provider-add') as HTMLDetailsElement
    expect(details.open).toBe(false)
    click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '编辑') ?? null)
    // key={editingId} re-mounts the details so «编辑» opens it — re-query.
    const reopened = host.querySelector('details.provider-add') as HTMLDetailsElement
    expect(reopened.open).toBe(true)
    expect((reopened.querySelector('input[placeholder^="Base URL"]') as HTMLInputElement).value).toBe('https://api.deepseek.com/v1')
    expect(reopened.querySelector('input[aria-label="ASR 转写模型"]') !== null).toBe(true)
    expect((reopened.querySelector('input[aria-label="ASR 转写模型"]') as HTMLInputElement).value).toBe('mimo-v2.5-asr')
    // Saving an edit keeps the provider id and lets the key stay empty.
    input(reopened.querySelector('input[aria-label="ASR 转写模型"]') as HTMLInputElement, 'whisper-1')
    click(Array.from(reopened.querySelectorAll('button')).find((b) => b.textContent === '保存修改') ?? null)
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p1', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', models: { asr: 'whisper-1' } })
    )
  })
})

describe('ManualAdd (批5: busy + Enter + success-only clearing)', () => {
  it('collects course/lesson ids, calls onAdd, and clears ONLY on success', async () => {
    const onAdd = vi.fn(async () => true)
    const host = mount(<ManualAdd onAdd={onAdd} />)
    const fields = host.querySelectorAll<HTMLInputElement>('input.qa-input')
    input(fields[0], 'c9')
    input(fields[1], 'l9')
    click(host.querySelector('button'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(onAdd).toHaveBeenCalledWith('c9', 'l9')
    expect(fields[0]!.value).toBe('')
    expect(fields[1]!.value).toBe('')
  })

  it('a failed add keeps the ids (they are the expensive-to-retype part)', async () => {
    const onAdd = vi.fn(async () => false)
    const host = mount(<ManualAdd onAdd={onAdd} />)
    const fields = host.querySelectorAll<HTMLInputElement>('input.qa-input')
    input(fields[0], 'c9')
    input(fields[1], 'l9')
    click(host.querySelector('button'))
    await act(async () => {
      await Promise.resolve()
    })
    expect(fields[0]!.value).toBe('c9')
    expect(fields[1]!.value).toBe('l9')
    expect((host.querySelector('button') as HTMLButtonElement).textContent).toBe('添加课程与课时')
  })

  it('Enter submits and the empty-id guard blocks an incomplete form', async () => {
    let resolveAdd: (v: boolean) => void = () => undefined
    const onAdd = vi.fn(
      () => new Promise<boolean>((resolve) => {
        resolveAdd = resolve
      })
    )
    const host = mount(<ManualAdd onAdd={onAdd} />)
    const fields = host.querySelectorAll<HTMLInputElement>('input.qa-input')
    // Enter with only the course id filled must NOT fire a half request.
    input(fields[0], 'c1')
    fields[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onAdd).not.toHaveBeenCalled()
    input(fields[1], 'l1')
    fields[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(onAdd).toHaveBeenCalledWith('c1', 'l1')
    // Busy window: the button reads 添加中… until the add resolves.
    expect((host.querySelector('button') as HTMLButtonElement).textContent).toBe('添加中…')
    resolveAdd(true)
    await act(async () => {
      await Promise.resolve()
    })
    expect((host.querySelector('button') as HTMLButtonElement).textContent).toBe('添加课程与课时')
  })
})

describe('ToastArea inline action (M1-3)', () => {
  it('renders the action button and fires onAction', () => {
    const onAction = vi.fn()
    const host = mount(
      <ToastArea toasts={[{ id: 1, message: '会话已恢复，2 个失败任务可重试', kind: 'success', actionLabel: '去任务页', onAction }]} />
    )
    const action = host.querySelector<HTMLButtonElement>('.toast-action')
    expect(action?.textContent).toBe('去任务页')
    click(action)
    expect(onAction).toHaveBeenCalledOnce()
  })

  it('renders no action button when none is provided', () => {
    const host = mount(<ToastArea toasts={[{ id: 1, message: '普通提示', kind: 'info' }]} />)
    expect(host.querySelector('.toast-action')).toBeNull()
  })
})

describe('SettingsPanel cache-dir draft (P6, 2026-09-05)', () => {
  const baseProps = {
    session: 'logged_out' as const,
    sessionInfo: { savedAt: null, expiresAt: null },
    sessionBusy: false,
    onLogin: () => undefined,
    onLogout: () => undefined,
    providers: null,
    providerBusy: false,
    onSaveProvider: async () => true,
    onRemoveProvider: () => undefined,
    onSetCacheDir: () => undefined,
    onSetTheme: () => undefined,
    onChooseLibrary: () => undefined,
    onOpenPath: () => undefined
  }

  it('refills the cache draft when settings arrive after mount', () => {
    const host = mount(<SettingsPanel {...baseProps} settings={null} />)
    const draft = (): HTMLInputElement => host.querySelector('.settings-row input.qa-input') as HTMLInputElement
    expect(draft().value).toBe('')
    // Settings load async (settings tab restored as the initial tab): the
    // configured dir must reach the input instead of leaving it blank.
    act(() => {
      render(<SettingsPanel {...baseProps} settings={{ libraryRoot: 'L', cacheDir: 'C:\\lib\\cache', theme: 'auto' }} />, host)
    })
    expect(draft().value).toBe('C:\\lib\\cache')
  })

  it('批1 双源并列: the account block lists the B站 session in parallel with CAS', () => {
    const onBiliLogout = vi.fn()
    const host = mount(<SettingsPanel {...baseProps} settings={null} biliSession="logged_in" onBiliLogout={onBiliLogout} />)
    const row = host.querySelector('[data-testid="bili-account-settings"]')
    expect(row?.textContent).toContain('B站·已登录')
    // A7 (plan 2026-09-13): the CAS badge carries the same state dot as the
    // topbar's — the settings page used to show a dotless «未登录».
    expect(host.querySelectorAll('.session-badge .badge-dot').length).toBe(2)
    click(Array.from(row!.querySelectorAll('button')).find((b) => b.textContent === '退出登录') ?? null)
    expect(onBiliLogout).toHaveBeenCalledOnce()
  })

  it('批1: a logged-out B站 session shows the state with no logout action', () => {
    const host = mount(<SettingsPanel {...baseProps} settings={null} biliSession="logged_out" />)
    expect(host.querySelector('[data-testid="bili-account-settings"]')?.textContent).toContain('B站·未登录')
    expect(host.querySelector('[data-testid="bili-account-settings"] button')).toBeNull()
  })

  it('批4: a failed config load surfaces an error row with retry instead of eternal blank', () => {
    const onRetryLoad = vi.fn()
    const host = mount(
      <SettingsPanel {...baseProps} settings={null} loadError={{ providers: '连接失败', settings: null }} onRetryLoad={onRetryLoad} />
    )
    const row = host.querySelector('[data-testid="settings-load-error"]')
    expect(row?.textContent).toContain('部分设置加载失败')
    expect(row?.textContent).toContain('连接失败')
    click(row!.querySelector('button'))
    expect(onRetryLoad).toHaveBeenCalledOnce()
  })
})

/** Harness exposing the latest useToasts state for hook assertions. */
function ToastHarness({ onState }: { onState: (s: ReturnType<typeof useToasts>) => void }): null {
  onState(useToasts())
  return null
}

describe('useToasts 批4 (error persistent + cap 3 + manual close)', () => {
  function harness(): { current: ReturnType<typeof useToasts> } {
    const ref: { current: ReturnType<typeof useToasts> } = { current: null as unknown as ReturnType<typeof useToasts> }
    mount(<ToastHarness onState={(s) => (ref.current = s)} />)
    return ref
  }

  it('an error toast survives its old auto-dismiss window and closes only manually', () => {
    vi.useFakeTimers()
    try {
      const h = harness()
      act(() => {
        h.current.toast('导出失败：路径不可写', 'error')
      })
      expect(h.current.toasts).toHaveLength(1)
      // The old 6.5s auto-dismiss is gone — the error must be read, then closed.
      act(() => {
        vi.advanceTimersByTime(10_000)
      })
      expect(h.current.toasts).toHaveLength(1)
      act(() => {
        h.current.dismiss(h.current.toasts[0]!.id)
      })
      expect(h.current.toasts).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('success toasts still auto-dismiss', () => {
    vi.useFakeTimers()
    try {
      const h = harness()
      act(() => {
        h.current.toast('已保存', 'success')
      })
      act(() => {
        vi.advanceTimersByTime(4_000)
      })
      expect(h.current.toasts).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('caps at 3 visible toasts — the oldest yields first (no TopBar occlusion)', () => {
    const h = harness()
    act(() => {
      h.current.toast('一')
      h.current.toast('二')
      h.current.toast('三')
      h.current.toast('四', 'error')
    })
    expect(h.current.toasts.map((t) => t.message)).toEqual(['二', '三', '四'])
  })
})

describe('useToasts D1 合并去重 (same kind+message merges with a count)', () => {
  function harness(): { current: ReturnType<typeof useToasts> } {
    const ref: { current: ReturnType<typeof useToasts> } = { current: null as unknown as ReturnType<typeof useToasts> }
    mount(<ToastHarness onState={(s) => (ref.current = s)} />)
    return ref
  }

  const entry = (id: number, message: string, kind: 'success' | 'error' | 'info' = 'error'): ToastItem => ({
    id,
    message,
    kind
  })

  it('a recurring identical error merges into one toast with an incremented count', () => {
    const merged = mergeToast([entry(1, '检测到代理接管了校园域名解析')], entry(2, '检测到代理接管了校园域名解析'))
    expect(merged).toHaveLength(1)
    expect(merged[0]!.count).toBe(2)
    expect(merged[0]!.id).toBe(1)
  })

  it('the merged toast moves to the end — recency decides what the FIFO cap evicts', () => {
    const list = [entry(1, '旧'), entry(2, '中'), entry(3, '新'), entry(4, '最新')]
    const merged = mergeToast(list, entry(5, '旧'))
    expect(merged.map((t) => t.message)).toEqual(['中', '新', '最新', '旧'])
    expect(merged[3]!.id).toBe(1)
    expect(merged[3]!.count).toBe(2)
  })

  it('different messages or kinds still enqueue separately', () => {
    const list = [entry(1, '同一句')]
    expect(mergeToast(list, entry(2, '另一句'))).toHaveLength(2)
    expect(mergeToast(list, entry(2, '同一句', 'info'))).toHaveLength(2)
  })

  it('a fresh entry beyond the cap still evicts the oldest', () => {
    const list = [entry(1, '一'), entry(2, '二'), entry(3, '三')]
    expect(mergeToast(list, entry(4, '四')).map((t) => t.message)).toEqual(['二', '三', '四'])
  })

  it('the hook routes repeats through the merge path', () => {
    const h = harness()
    act(() => {
      h.current.toast('检测到代理接管了校园域名解析', 'error')
      h.current.toast('检测到代理接管了校园域名解析', 'error')
      h.current.toast('检测到代理接管了校园域名解析', 'error')
    })
    expect(h.current.toasts).toHaveLength(1)
    expect(h.current.toasts[0]!.count).toBe(3)
  })

  it('健康巡查 2026-09-12: a merged (recurring) plain toast still auto-expires', () => {
    // The merge keeps the OLD entry id, so the old code's timer — which
    // dismissed the NEW id — filtered nothing and merged toasts lingered
    // until FIFO eviction.
    vi.useFakeTimers()
    try {
      const h = harness()
      act(() => {
        h.current.toast('已加载 6 门课程', 'success')
        h.current.toast('已加载 6 门课程', 'success')
        h.current.toast('已加载 6 门课程', 'success')
      })
      expect(h.current.toasts).toHaveLength(1)
      expect(h.current.toasts[0]!.count).toBe(3)
      act(() => {
        vi.advanceTimersByTime(4_000)
      })
      expect(h.current.toasts).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('健康巡查 2026-09-12: a recurrence resets the merged toast lifetime', () => {
    vi.useFakeTimers()
    try {
      const h = harness()
      act(() => {
        h.current.toast('复制成功', 'success')
      })
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      act(() => {
        // Second occurrence 3s in — the lifetime restarts from here.
        h.current.toast('复制成功', 'success')
      })
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      // 6s after the first push: the stale first timer must NOT have fired.
      expect(h.current.toasts).toHaveLength(1)
      expect(h.current.toasts[0]!.count).toBe(2)
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(h.current.toasts).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Dialog 焦点陷阱 (健康巡查 2026-09-12 批6)', () => {
  function openDialog(): { trigger: HTMLButtonElement; host: HTMLElement } {
    // A focused trigger outside the dialog — the element focus must return to.
    const trigger = document.createElement('button')
    trigger.textContent = '打开对话框'
    document.body.appendChild(trigger)
    trigger.focus()
    const host = document.createElement('div')
    document.body.appendChild(host)
    act(() => {
      render(<Dialog open title="确认" message="内容" onConfirm={() => undefined} onCancel={() => undefined} />, host)
    })
    return { trigger, host }
  }

  const dialogButtons = (): HTMLButtonElement[] =>
    Array.from(document.querySelectorAll('.dialog-actions button')) as HTMLButtonElement[]

  it('Tab from the last action wraps back to the first', () => {
    const { host } = openDialog()
    const buttons = dialogButtons()
    expect(buttons).toHaveLength(2)
    buttons[buttons.length - 1]!.focus()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    })
    expect(document.activeElement).toBe(buttons[0])
    render(null, host)
  })

  it('Shift+Tab from the first action wraps to the last', () => {
    const { host } = openDialog()
    const buttons = dialogButtons()
    buttons[0]!.focus()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }))
    })
    expect(document.activeElement).toBe(buttons[buttons.length - 1])
    render(null, host)
  })

  it('Tab with focus outside the dialog pulls it back inside', () => {
    const { host } = openDialog()
    document.body.focus()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
    })
    expect(dialogButtons().includes(document.activeElement as HTMLButtonElement)).toBe(true)
    render(null, host)
  })

  it('closing the dialog returns focus to the element that opened it', () => {
    const { trigger, host } = openDialog()
    act(() => {
      render(null, host)
    })
    expect(document.activeElement).toBe(trigger)
  })
})

describe('ToastArea D1 (recurrence count badge)', () => {
  it('shows the ×N badge only when a toast repeated', () => {
    const host = mount(
      <ToastArea
        toasts={[{ id: 1, message: '失败', kind: 'error', count: 3 }, { id: 2, message: '单次', kind: 'info' }]}
      />
    )
    const counts = host.querySelectorAll('.toast-count')
    expect(counts).toHaveLength(1)
    expect(counts[0]!.textContent).toBe('×3')
  })

  it('the count badge explains itself on hover', () => {
    const host = mount(<ToastArea toasts={[{ id: 1, message: '失败', kind: 'error', count: 2 }]} />)
    expect(host.querySelector('.toast-count')?.getAttribute('title')).toBe('同样的提示出现了 2 次')
  })
})

describe('ToastArea 批4 (kind icon + close button)', () => {
  it('renders a close button per toast and calls onDismiss with its id', () => {
    const onDismiss = vi.fn()
    const host = mount(
      <ToastArea toasts={[{ id: 7, message: '失败', kind: 'error' }]} onDismiss={onDismiss} />
    )
    const close = host.querySelector<HTMLButtonElement>('.toast-close')
    expect(close).not.toBeNull()
    click(close)
    expect(onDismiss).toHaveBeenCalledWith(7)
  })

  it('renders the kind icon (color alone must not carry the type)', () => {
    const host = mount(<ToastArea toasts={[{ id: 1, message: '失败', kind: 'error' }, { id: 2, message: '好了', kind: 'success' }]} />)
    expect(host.querySelectorAll('.toast-icon')).toHaveLength(2)
  })
})

describe('SettingsPanel 批5 细节', () => {
  const base = {
    session: 'logged_out' as const,
    sessionInfo: { savedAt: null, expiresAt: null },
    sessionBusy: false,
    onLogin: () => undefined,
    onLogout: () => undefined,
    providers: null,
    providerBusy: false,
    onSaveProvider: async () => true,
    onRemoveProvider: () => undefined,
    onSetCacheDir: () => undefined,
    onSetTheme: () => undefined,
    onChooseLibrary: () => undefined,
    onOpenPath: () => undefined
  }
  const LOADED = { libraryRoot: 'L', cacheDir: 'C:/cache', theme: 'dark' as const }

  it('an expired session says «已于 X 过期» instead of presenting the past deadline as valid', () => {
    const past = Date.now() - 86_400_000
    const host = mount(
      <SettingsPanel
        {...base}
        session="expired"
        sessionInfo={{ savedAt: '2026-09-01T00:00:00Z', expiresAt: past }}
        settings={LOADED}
      />
    )
    expect(host.textContent).toContain('已于')
    expect(host.textContent).toContain('过期')
    expect(host.textContent).not.toContain('有效期至')
  })

  it('the theme select is disabled while settings load (no «跟随系统→深色» flash)', () => {
    const loading = mount(<SettingsPanel {...base} settings={null} />)
    expect((loading.querySelector('.theme-select') as HTMLSelectElement).disabled).toBe(true)
    const loaded = mount(<SettingsPanel {...base} settings={LOADED} />)
    expect((loaded.querySelector('.theme-select') as HTMLSelectElement).disabled).toBe(false)
  })

  it('the library path reads «加载中…» while settings load, not a bare ellipsis', () => {
    const host = mount(<SettingsPanel {...base} settings={null} />)
    expect(host.querySelector('.settings-path')?.textContent).toBe('加载中…')
  })

  it('缓存保存 is dirty-checked: unchanged value keeps the button disabled', () => {
    const onSetCacheDir = vi.fn()
    const host = mount(<SettingsPanel {...base} settings={LOADED} onSetCacheDir={onSetCacheDir} />)
    const save = (): HTMLButtonElement =>
      Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '保存') as HTMLButtonElement
    expect(save().disabled).toBe(true)
    click(save())
    expect(onSetCacheDir).not.toHaveBeenCalled()
  })

  it('a finished migration keeps a persistent restart notice on screen', () => {
    const host = mount(<SettingsPanel {...base} settings={LOADED} libraryMigrated />)
    expect(host.querySelector('[data-testid="migration-restart-notice"]')?.textContent).toContain('重启应用后生效')
  })

  // 批6 (plan 2026-09-19, D4): 资料库备份入口——busy 三件套（省略号文案 +
  // disabled + hook 侧 in-flight 守卫）与既有慢操作按钮同一形态。
  it('批6: the library backup button shares the busy trio («备份中…» + disabled)', () => {
    const onExportLibraryBackup = vi.fn()
    const idle = mount(
      <SettingsPanel {...base} settings={LOADED} onExportLibraryBackup={onExportLibraryBackup} />
    )
    const idleBtn = idle.querySelector('[data-testid="export-library-backup"]') as HTMLButtonElement
    expect(idleBtn.textContent).toBe('备份资料库…')
    expect(idleBtn.disabled).toBe(false)
    click(idleBtn)
    expect(onExportLibraryBackup).toHaveBeenCalledOnce()

    const busy = mount(
      <SettingsPanel {...base} settings={LOADED} onExportLibraryBackup={onExportLibraryBackup} backupBusy />
    )
    const busyBtn = busy.querySelector('[data-testid="export-library-backup"]') as HTMLButtonElement
    expect(busyBtn.textContent).toBe('备份中…')
    expect(busyBtn.disabled).toBe(true)
    click(busyBtn)
    expect(onExportLibraryBackup).toHaveBeenCalledTimes(1) // busy 时不放行连点
  })

  // 终审修复波 B4: 声明层纪律——备份口径必须活在用户做选择的位置。「仅备份
  // 数据库文件、附件不在内、暂不支持还原」此前只写在代码注释里，用户点按钮
  // 前看不见。与按钮同条件渲染（没有备份入口时不出现孤儿提示）。
  it('终审修复波 B4: the backup hint sits next to the button (附件不在内 + 无还原)', () => {
    const host = mount(
      <SettingsPanel {...base} settings={LOADED} onExportLibraryBackup={vi.fn()} />
    )
    const hint = host.querySelector('[data-testid="export-library-backup-hint"]')
    expect(hint?.textContent).toContain('仅备份数据库文件')
    expect(hint?.textContent).toContain('关键帧与 PPT 等附件不在内')
    expect(hint?.textContent).toContain('暂不支持从备份还原')
  })

  it('终审修复波 B4: no backup entry, no orphan hint', () => {
    const host = mount(<SettingsPanel {...base} settings={LOADED} />)
    expect(host.querySelector('[data-testid="export-library-backup-hint"]')).toBeNull()
  })
})

/**
 * 批6 (H21, plan 2026-09-28): 设置页三个慢操作按钮补 busy 三件套（文案省略号 +
 * disabled + hook 侧 in-flight 守卫）。「重试」连点会打两轮 providers.list +
 * settings.get；「退出登录」（B站）连点会打两次 bilibili.logout；「浏览…」连点
 * 会弹两个原生文件夹选择框。
 */
describe('SettingsPanel 批6 H21: 重试 / B站退出 / 浏览的在途态', () => {
  const baseProps = {
    session: 'logged_out' as const,
    sessionInfo: { savedAt: null, expiresAt: null },
    sessionBusy: false,
    onLogin: () => undefined,
    onLogout: () => undefined,
    providers: null,
    providerBusy: false,
    onSaveProvider: async () => true,
    onRemoveProvider: () => undefined,
    onSetCacheDir: () => undefined,
    onSetTheme: () => undefined,
    onChooseLibrary: () => undefined,
    onOpenPath: () => undefined
  }

  it('B站「退出登录」在途时读「退出中…」并禁用，连点只发一次 IPC', async () => {
    const gate: { settle?: () => void } = {}
    const onBiliLogout = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          gate.settle = resolve
        })
    )
    const host = mount(<SettingsPanel {...baseProps} settings={null} biliSession="logged_in" onBiliLogout={onBiliLogout} />)
    const button = (): HTMLButtonElement | null =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="bili-account-settings"] button')).find(
        (b) => b.textContent === '退出登录' || b.textContent === '退出中…'
      ) ?? null
    click(button())
    click(button())
    await vi.waitFor(() => expect(onBiliLogout).toHaveBeenCalledTimes(1))
    expect(button()?.textContent).toBe('退出中…')
    expect(button()?.disabled).toBe(true)
    gate.settle?.()
    await vi.waitFor(() => expect(button()?.textContent).toBe('退出登录'))
    expect(button()?.disabled).toBe(false)
  })

  it('加载失败「重试」在途时读「重试中…」并禁用，连点只发一次', async () => {
    const gate: { settle?: () => void } = {}
    const onRetryLoad = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          gate.settle = resolve
        })
    )
    const host = mount(
      <SettingsPanel {...baseProps} settings={null} loadError={{ providers: '连接失败', settings: null }} onRetryLoad={onRetryLoad} />
    )
    const button = (): HTMLButtonElement | null =>
      Array.from(host.querySelectorAll<HTMLButtonElement>('[data-testid="settings-load-error"] button')).find(
        (b) => b.textContent === '重试' || b.textContent === '重试中…'
      ) ?? null
    click(button())
    click(button())
    await vi.waitFor(() => expect(onRetryLoad).toHaveBeenCalledTimes(1))
    expect(button()?.textContent).toBe('重试中…')
    expect(button()?.disabled).toBe(true)
    gate.settle?.()
    await vi.waitFor(() => expect(button()?.disabled).toBe(false))
  })

  it('任务缓存「浏览…」在途时读「浏览中…」并禁用，连点只发一次', async () => {
    const gate: { settle?: () => void } = {}
    const onChooseCacheDir = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          gate.settle = resolve
        })
    )
    const host = mount(<SettingsPanel {...baseProps} settings={null} onChooseCacheDir={onChooseCacheDir} />)
    // 批7 (P27) 后：「资料库」行读「迁移到…」（带确认闸门），只有「任务缓存」行
    // 还是无害的「浏览…」——按行定位仍然必须，别点到资料库那颗
    const cacheRow = (): Element | null =>
      Array.from(host.querySelectorAll('.settings-row')).find((r) => r.textContent?.includes('任务缓存')) ?? null
    const button = (): HTMLButtonElement | null =>
      Array.from(cacheRow()?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
        (b) => b.textContent === '浏览…' || b.textContent === '浏览中…'
      ) ?? null
    click(button())
    click(button())
    await vi.waitFor(() => expect(onChooseCacheDir).toHaveBeenCalledTimes(1))
    expect(button()?.textContent).toBe('浏览中…')
    expect(button()?.disabled).toBe(true)
    gate.settle?.()
    await vi.waitFor(() => expect(button()?.textContent).toBe('浏览…'))
  })
})

/**
 * 批7 (P27, plan 2026-10-18-ux-audit-remediation)：资料库迁移的确认闸门。
 *
 * 根因：「浏览…」与任务缓存那行的无害按钮同名，掩盖了「整库迁移 + 需重启」
 * 的重量——renderer 的 chooseLibrary 直接发 IPC，选完目录即 migrateLibrary
 * （main 侧只守「有任务在跑则拒绝」）。退出登录/删除 Provider/清空任务都有
 * Dialog 确认，唯独重量最大的整库迁移没有。
 */
describe('SettingsPanel 批7 P27: 资料库迁移确认闸门', () => {
  const base = {
    session: 'logged_out' as const,
    sessionInfo: { savedAt: null, expiresAt: null },
    sessionBusy: false,
    onLogin: () => undefined,
    onLogout: () => undefined,
    providers: null,
    providerBusy: false,
    onSaveProvider: async () => true,
    onRemoveProvider: () => undefined,
    onSetCacheDir: () => undefined,
    onSetTheme: () => undefined,
    onChooseLibrary: () => undefined,
    onOpenPath: () => undefined
  }
  const LOADED = { libraryRoot: 'L', cacheDir: 'C:/cache', theme: 'dark' as const }

  const migrateBtn = (host: HTMLElement): HTMLButtonElement | null =>
    host.querySelector<HTMLButtonElement>('[data-testid="library-migrate"]')

  it('按钮读「迁移到…」而不是无害的「浏览…」（与任务缓存行消歧）', () => {
    // onChooseCacheDir 给了，任务缓存行的「浏览…」才渲染——对照才成立
    const host = mount(<SettingsPanel {...base} settings={LOADED} onChooseCacheDir={vi.fn()} />)
    expect(migrateBtn(host)?.textContent).toBe('迁移到…')
    // 任务缓存行仍然是那颗无害的「浏览…」
    const cacheRow = Array.from(host.querySelectorAll('.settings-row')).find((r) => r.textContent?.includes('任务缓存'))
    expect(cacheRow?.textContent).toContain('浏览…')
  })

  it('迁移在途时按钮读「迁移中…」+ disabled，点不开确认弹窗', () => {
    const onChooseLibrary = vi.fn()
    const host = mount(<SettingsPanel {...base} settings={LOADED} onChooseLibrary={onChooseLibrary} libraryBusy />)
    expect(migrateBtn(host)?.textContent).toBe('迁移中…')
    expect(migrateBtn(host)?.disabled).toBe(true)
    click(migrateBtn(host))
    expect(host.querySelector('.dialog')).toBeNull()
    expect(onChooseLibrary).not.toHaveBeenCalled()
  })

  it('点「迁移到…」先出共享 Dialog 确认：四件事实齐全，且不直接发 IPC', () => {
    const onChooseLibrary = vi.fn()
    const host = mount(<SettingsPanel {...base} settings={LOADED} onChooseLibrary={onChooseLibrary} />)
    click(migrateBtn(host))
    const dialog = host.querySelector('.dialog')
    expect(dialog).not.toBeNull()
    expect(dialog?.querySelector('.dialog-title')?.textContent).toBe('迁移资料库到新位置？')
    const message = dialog?.querySelector('.dialog-message')?.textContent ?? ''
    expect(message).toContain('全部数据')
    expect(message).toContain('重启应用才能生效')
    expect(message).toContain('旧资料库会保留作兜底')
    expect(message).toContain('暂时不支持从新位置还原回旧位置')
    // 批7 审查回补（声明层纪律「只写能核对的事实」）：main 侧 migrateLibrary
    // 是**复制**语义（library/migrate.ts:4-8 源目录永不被写入；:70 db.backup、
    // :89 cp 递归复制；ipc.ts:1053 只重写指针）——「移动」既无源码依据又与
    // 「旧库保留作兜底」自相矛盾。正向钉「复制到」+ 负向钉「移动」，防回归。
    expect(message).toContain('复制到')
    expect(message).not.toContain('移动')
    // 确认键读「选择新位置」——说出下一步真的会发生什么
    const confirm = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((b) => b.textContent === '选择新位置')
    expect(confirm).not.toBeUndefined()
    // 闸门生效：弹窗开着的时候 IPC 还没发
    expect(onChooseLibrary).not.toHaveBeenCalled()
  })

  it('确认后才走 onChooseLibrary；取消则不发且弹窗关闭', () => {
    const onChooseLibrary = vi.fn()
    const host = mount(<SettingsPanel {...base} settings={LOADED} onChooseLibrary={onChooseLibrary} />)
    // 取消支：弹窗关、IPC 不发
    click(migrateBtn(host))
    click(Array.from(host.querySelectorAll<HTMLButtonElement>('.dialog button')).find((b) => b.textContent === '取消') ?? null)
    expect(host.querySelector('.dialog')).toBeNull()
    expect(onChooseLibrary).not.toHaveBeenCalled()
    // 确认支：弹窗关、IPC 发一次
    click(migrateBtn(host))
    click(Array.from(host.querySelectorAll<HTMLButtonElement>('.dialog button')).find((b) => b.textContent === '选择新位置') ?? null)
    expect(onChooseLibrary).toHaveBeenCalledOnce()
    expect(host.querySelector('.dialog')).toBeNull()
  })
})
