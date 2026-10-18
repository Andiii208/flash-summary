import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import QRCode from 'qrcode'
import type { BilibiliResolveResult, SeuSummaryBridge } from '../../shared/bridge'
import { formatDuration } from '../../shared/format'
import { useModalScrollLock } from '../ui/use-modal-scroll-lock'
import { useFocusTrap } from '../ui/use-focus-trap'
import { isTopmostModalLayer } from '../ui/modal-layer'
import { OWN_ACCOUNT_HINT } from './TopBar'

export interface BiliImportDialogProps {
  bridge: SeuSummaryBridge
  open: boolean
  /** App-owned session state (TopBar badge reads the same value). */
  sessionState: 'logged_in' | 'logged_out' | null
  /** Re-read bridge.bilibili.session — called on open and after QR confirm. */
  onSessionRefresh: () => void
  onLogout: () => void
  onImported: (courseId: string, lessonIds: string[]) => void
  onClose: () => void
  toast: (message: string, kind?: 'info' | 'error' | 'success') => void
}

interface PreviewState extends BilibiliResolveResult {
  selected: number[]
}

type LoginPhase = 'idle' | 'qr' | 'confirmed'

const POLL_INTERVAL_MS = 2000 // official login page cadence (~2s)

/** Default page selection: the requested P, or every page when there are few. */
function defaultSelection(preview: BilibiliResolveResult): number[] {
  if (preview.requestedPage != null) return [preview.requestedPage]
  if (preview.pages.length <= 5) return preview.pages.map((p) => p.page)
  return [preview.pages[0]?.page ?? 1]
}

function togglePage(selected: number[], page: number): number[] {
  return selected.includes(page) ? selected.filter((p) => p !== page) : [...selected, page].sort((a, b) => a - b)
}

/** Rough study-time estimate for the selected pages («约 N 分钟»).
 *  批7 (T49): 时长口径统一到 shared/format.formatDuration（时间戳用 mm:ss、
 *  时长用中文单位），不再自己算分钟。 */
function totalDuration(preview: PreviewState): string {
  const seconds = preview.pages
    .filter((p) => preview.selected.includes(p.page))
    .reduce((sum, p) => sum + p.duration, 0)
  return formatDuration(Math.max(1, seconds))
}

/** Monogram fallback: first meaningful character (skip decorative punctuation like «【»). */
function monogram(title: string): string {
  const match = /[0-9A-Za-z\u4e00-\u9fff]/.exec(title)
  return match?.[0] ?? title.slice(0, 1)
}

/** UP line: the real name when present, mid as fallback (names over numbers). */
function upLabel(preview: PreviewState): string {
  if (preview.upName != null && preview.upName !== '') return `UP ${preview.upName}`
  if (preview.upMid != null) return `UP ${preview.upMid}`
  return ''
}

function statusLabel(status: string): string {
  if (status === 'confirmed') return '登录成功'
  if (status === 'scanned') return '已扫码，请在手机上确认'
  if (status === 'expired') return '二维码已过期，请重新点击「扫码登录」'
  if (status === 'inactive') return '请重新点击「扫码登录」'
  return '等待扫码…'
}

/**
 * 批1 双源并列（plan 2026-09-07）：B站导入从侧栏底部折叠面板升格为一级
 * 对话框——与东大「刷新课程」同层的入口，解析→选分P→扫码登录→导入全程
 * 在对话框内完成；二维码放大到 220px，B站账号行常显登录状态。
 */
export function BiliImportDialog({ bridge, open, sessionState, onSessionRefresh, onLogout, onImported, onClose, toast }: BiliImportDialogProps): JSX.Element | null {
  useModalScrollLock(open)
  // 健康巡查 2026-09-12 批6: same focus discipline as Dialog (the trap only
  // arms while the dialog is rendered).
  const cardRef = useRef<HTMLDivElement>(null)
  useFocusTrap(open, cardRef)
  const [input, setInput] = useState('')
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [busy, setBusy] = useState(false)
  // 健康巡查 2026-09-12 批5: which operation owns the busy state — resolve and
  // import share the disabled flag but their buttons need distinct labels.
  // 批4: busyKind 覆盖扫码登录——登录在途时按钮读「登录中…」并置灰
  // （AGENTS.md busy 约定：慢操作文案加省略号 + disabled + in-flight 守卫）。
  const [busyKind, setBusyKind] = useState<'resolve' | 'login' | 'import' | null>(null)
  const [qrImage, setQrImage] = useState<string | null>(null)
  const [qrStatus, setQrStatus] = useState<string>('')
  const [loginPhase, setLoginPhase] = useState<LoginPhase>('idle')
  // 批5 评审补口: 轮询的原始状态（qrStatus 存的是给人看的中文文案，判不了子态）。
  // 相位停在 'qr' 期间有两条子路：还在等（waiting/scanned）与这张码已经没用了
  // （expired/inactive）——后者必须把主按钮放回可点，否则用户卡死在等待扫码。
  const [qrScanStatus, setQrScanStatus] = useState<'inactive' | 'waiting' | 'scanned' | 'confirmed' | 'expired' | null>(null)
  const pendingPages = useRef<number[] | null>(null)
  /** 过期/失效子态：主进程在 expired 时就把 qrcodeKey 置空（app-context.ts 的
   *  `else if (poll.status === 'expired') bilibiliQr = null`），此后轮询只会回
   *  'inactive'——两个值都算「这张码不能用了，恢复动作是重新取码」。 */
  const qrStale = loginPhase === 'qr' && (qrScanStatus === 'expired' || qrScanStatus === 'inactive')
  /** 批7 (P28): 扫码等待期（qr 相位且这张码还有效）——「待导入集合」在点
   *  「扫码登录后导入」那一刻就已冻结（pendingPages），此后对分P选择区的编辑
   *  会被静默忽略：用户看着选了 A、实际导入的是 B。等待期禁用（**不隐藏**——
   *  布局保持稳定，冻结的选择仍然看得见）分P chip 与全选/清空；码过期/失效
   *  （qrStale）时解冻——那时点主按钮会重新冻结当前选择再取码。 */
  const selectionFrozen = loginPhase === 'qr' && !qrStale
  /** 批7 (P30): 二维码渲染失败的死胡同兜底——保留 qrUrl 文本与「重新获取二维码」
   *  按钮。此前 catch 只改一行状态文案，轮询却继续：用户既没有可扫的码，也只能
   *  靠关窗重开（open 复位会连已选分P一起清掉）。 */
  const [qrUrl, setQrUrl] = useState<string | null>(null)
  const [qrRenderFailed, setQrRenderFailed] = useState(false)

  // A fresh resolve/import surface per open: a stale preview from a previous
  // session must not survive into the next one. onSessionRefresh is a stable
  // useCallback in App — only `open` may re-trigger this reset.
  // 批6 (H21): 复位连 busy 三件套一起——上次残留的在途态（尤其 startLoginFlow
  // 中途关闭对话框）会让重开时主按钮停在「登录中…」+禁用，用户以为坏了。
  useEffect(() => {
    if (open) {
      setPreview(null)
      setInput('')
      setLoginPhase('idle')
      setQrImage(null)
      setQrStatus('')
      setQrScanStatus(null)
      setQrUrl(null)
      setQrRenderFailed(false)
      setBusy(false)
      setBusyKind(null)
      onSessionRefresh()
    }
  }, [open])

  // 批6 (H21/H30): setBusy 补 try/finally——IPC reject 时 finally 照旧解锁，
  // 此前 reject 会把 busy 永真（按钮永远「解析中…」+disabled，只能关对话框重开）。
  const resolve = async (): Promise<void> => {
    if (input.trim() === '' || busy) return
    setBusy(true)
    setBusyKind('resolve')
    try {
      const res = await bridge.bilibili.resolve(input.trim())
      if (!res.ok || res.value == null) {
        toast(res.error ?? '解析失败', 'error')
        return
      }
      setPreview({ ...res.value, selected: defaultSelection(res.value) })
    } finally {
      setBusy(false)
      setBusyKind(null)
    }
  }

  // 批6 (H21/H30): 同上——reject 不再把 busy 锁死。
  const doImport = async (pages: number[]): Promise<void> => {
    if (preview == null) return
    setBusy(true)
    setBusyKind('import')
    try {
      const res = await bridge.bilibili.import({ bvid: preview.bvid, pages })
      if (!res.ok || res.value == null) {
        toast(res.error ?? '导入失败', 'error')
        return
      }
      setPreview(null)
      setInput('')
      onImported(res.value.courseId, res.value.lessonIds)
      onClose()
    } finally {
      setBusy(false)
      setBusyKind(null)
    }
  }

  // QR login polling: one effect owns the interval so unmount / close /
  // re-scan cannot leave a dangling timer hammering the passport endpoint.
  //
  // 健康巡查 2026-09-12: this effect previously had NO deps array — every
  // render tore down and recreated the 2s interval, and while a task is
  // running App re-renders on each progress event (often <2s apart), so the
  // interval never got to fire and the QR flow starved at «等待扫码…». The
  // interval now lives on [open, loginPhase]; callbacks ride in through refs.
  const doImportRef = useRef(doImport)
  doImportRef.current = doImport
  const onSessionRefreshRef = useRef(onSessionRefresh)
  onSessionRefreshRef.current = onSessionRefresh
  useEffect(() => {
    if (!open || loginPhase !== 'qr') return
    let cancelled = false
    const interval = setInterval(() => {
      void (async () => {
        const poll = await bridge.bilibili.loginStatus()
        if (cancelled || !poll.ok || poll.value == null) return
        setQrStatus(statusLabel(poll.value.status))
        setQrScanStatus(poll.value.status)
        if (poll.value.status === 'confirmed') {
          setLoginPhase('confirmed')
          setQrImage(null)
          onSessionRefreshRef.current()
          const pending = pendingPages.current
          pendingPages.current = null
          if (pending != null && pending.length > 0) void doImportRef.current(pending)
        }
      })()
    }, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [open, loginPhase, bridge])

  // Esc closes — same convention as Dialog/CourseMapDialog (批3 统一).
  // 批1 (P13 验收项「Esc 只关一层」): 只有最上层的模态层响应。
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && isTopmostModalLayer(cardRef.current)) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const startLoginFlow = async (): Promise<void> => {
    setBusy(true)
    setBusyKind('login')
    try {
      const res = await bridge.bilibili.login()
      if (!res.ok || res.value == null) {
        toast(res.error ?? '无法开始扫码登录', 'error')
        return
      }
      setLoginPhase('qr')
      setQrStatus('等待扫码…')
      // 新码的等待窗口从第一刻起算：清掉上一张码的子态，首个轮询 tick 之前
      // 按钮就已是「等待扫码…」+ 禁用（不能因为上一张码过期而留一个可点的缝）。
      setQrScanStatus(null)
      // 批7 (P30): qrUrl 先落状态再渲染——渲染失败时它成为唯一的可扫载体。
      setQrUrl(res.value.qrUrl)
      setQrRenderFailed(false)
      try {
        const dataUrl = await QRCode.toDataURL(res.value.qrUrl, { margin: 1, width: 220 })
        setQrImage(dataUrl)
      } catch {
        // 批7 (P30): 死胡同变有出路——给出 qrUrl 文本（可复制链接）+ 一颗
        // 「重新获取二维码」（重取即重走取码流程）。轮询仍在继续，状态行
        // 如实说明，不谎称「请用手机App确认」这种没有码可扫的指引。
        setQrRenderFailed(true)
        setQrStatus('二维码图片渲染失败——可复制下方链接到手机浏览器打开登录，或点「重新获取二维码」重试；轮询仍在继续')
      }
    } finally {
      setBusy(false)
      setBusyKind(null)
    }
  }

  const onImportClick = (): void => {
    // 批5 (P15): 等待扫码期间按钮已 disabled，这里再加同一守卫（双保险）——
    // 再点一次会重新取码，把手机上那张已经扫过的码作废。
    // 评审补口: 守卫只覆盖「还在等」这一支；过期/失效（qrStale）时点它是**恢复**
    // 动作（重新取码），正是状态行让用户做的事，不能一起挡掉。
    // 批7 (P28): 守卫与选择区禁用同源（selectionFrozen），一份真相。
    if (preview == null || busy || selectionFrozen) return
    if (preview.selected.length === 0) {
      toast('请至少选择一个分P', 'error')
      return
    }
    if (sessionState === 'logged_in') {
      void doImport(preview.selected)
      return
    }
    pendingPages.current = preview.selected
    void startLoginFlow()
  }

  if (!open) return null
  const pageCount = preview?.pages.length ?? 0
  const manyPages = pageCount > 5
  const loggedIn = sessionState === 'logged_in'
  return (
    <div
      class="bili-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="导入B站视频"
      data-testid="bili-import-dialog"
      onClick={(e) => {
        // 批6 (H21): 解析/登录/导入在途时点背衬不关窗——关掉会打断正在进行的
        // QR 登录轮询（pendingPages 与轮询 effect 一起没了），导入半途而废。
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div class="bili-dialog-card" ref={cardRef}>
        <div class="bili-dialog-head">
          <h2>导入 B站视频</h2>
          <button class="btn small" onClick={onClose} aria-label="关闭导入对话框">
            关闭
          </button>
        </div>
        <p class="bili-dialog-hint">粘贴视频或合集链接（BV 号 / b23.tv 短链均可），解析后选择要生成笔记的分P。</p>
        <div class="bili-row">
          <input
            class="qa-input"
            value={input}
            placeholder="粘贴视频链接或 BV 号"
            onInput={(e) => setInput((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void resolve()
            }}
          />
          <button class="btn small" disabled={busy} onClick={() => void resolve()}>
            {busyKind === 'resolve' ? '解析中…' : '解析'}
          </button>
        </div>
        {preview != null && (
          <div class="bili-preview">
            <div class="bili-head">
              {preview.coverDataUrl != null ? (
                <img class="bili-cover" src={preview.coverDataUrl} alt="" width={72} height={45} />
              ) : (
                <div class="bili-cover bili-cover-fallback" aria-hidden="true">
                  {monogram(preview.title)}
                </div>
              )}
              <div class="bili-head-text">
                <div class="bili-title">{preview.title}</div>
                <div class="bili-meta">
                  共 {pageCount} 个分P{upLabel(preview) !== '' ? ` · ${upLabel(preview)}` : ''}
                </div>
              </div>
            </div>
            <div class="bili-pages" role="group" aria-label="选择要导入的分P">
              {preview.pages.map((p) => {
                const active = preview.selected.includes(p.page)
                return (
                  <button
                    key={p.page}
                    type="button"
                    class={`bili-chip${active ? ' active' : ''}`}
                    aria-pressed={active}
                    disabled={selectionFrozen}
                    title={selectionFrozen ? '扫码等待期间不能修改——将导入下方已冻结的选择' : p.part !== '' ? p.part : `P${p.page}`}
                    onClick={() => setPreview({ ...preview, selected: togglePage(preview.selected, p.page) })}
                  >
                    {p.part !== '' ? p.part : `P${p.page}`}
                  </button>
                )
              })}
            </div>
            {manyPages && (
              <div class="bili-pages-tools">
                <button class="btn small ghost" disabled={selectionFrozen} onClick={() => setPreview({ ...preview, selected: preview.pages.map((p) => p.page) })}>
                  全选
                </button>
                <button class="btn small ghost" disabled={selectionFrozen} onClick={() => setPreview({ ...preview, selected: [] })}>
                  清空
                </button>
                <span class="bili-meta bili-selected-note">
                  已选 {preview.selected.length}/{pageCount} · 约 {totalDuration(preview)}
                </span>
              </div>
            )}
          </div>
        )}
        <div class="bili-account" data-testid="bili-account-row">
          <span class={`session-badge bili ${loggedIn ? 'logged_in' : 'logged_out'}`}>
            <span class="badge-dot" />
            B站·{loggedIn ? '已登录' : '未登录'}
          </span>
          {loggedIn && (
            <button class="btn small ghost" onClick={onLogout}>
              退出登录
            </button>
          )}
        </div>
        {/* 批5 (P15): 扫码等待期间主按钮不可点——此前 finally 里 setBusy(false) 之后
            按钮恢复可点，再点一次走 startLoginFlow() 重新取码，覆写 qrcodeKey，
            手机上那张已扫的码就此失效而界面还停在「等待扫码…」。
            评审补口: 禁用只覆盖「还在等」这一支。相位停在 qr 但码已过期/失效时，
            重新取码正是用户该做的恢复动作（状态行就是这么写的），按钮必须放回
            可点并读回「扫码登录后导入」——否则过期后唯一出路是关掉对话框重开，
            而 open 复位会把 preview 与已选分P 一起清掉。 */}
        <button
          class="btn primary bili-import-btn"
          disabled={busy || selectionFrozen || preview == null || preview.selected.length === 0}
          onClick={onImportClick}
        >
          {busyKind === 'import' ? '导入中…' : busyKind === 'login' ? '登录中…' : selectionFrozen ? '等待扫码…' : loggedIn ? '导入并生成笔记' : '扫码登录后导入'}
        </button>
        {/* 声明批5: 边界说明放在动作旁边——用户正要点「导入」，此刻才看得进去。
            说的是应用实际做了什么（拒绝付费内容、只要低清晰度），不是免责套话。 */}
        <p class="bili-boundary-note" data-testid="bili-boundary-note">
          {OWN_ACCOUNT_HINT}。本工具不支持付费/充电专属视频（会直接拒绝），视频仅取 480P 及以下用于抽取画面。
        </p>
        {loginPhase === 'qr' && (
          <div class="bili-qr">
            {qrImage != null && <img src={qrImage} alt="B站登录二维码" width={220} height={220} />}
            {/* 批7 (P30): 渲染失败的兜底——qrUrl 文本（选中即复制）+ 重新取码按钮。
                链接是 passport 域的登录 URL，只在对话框内展示、不做自动跳转
                （AGENTS.md：打开外部网址只走 main 侧固定常量）。 */}
            {qrRenderFailed && qrUrl != null && (
              <div class="bili-qr-fallback" data-testid="bili-qr-fallback">
                <p class="msg">二维码图片渲染失败。可复制下面这个链接，在手机浏览器打开完成登录：</p>
                <code class="bili-qr-url" data-testid="bili-qr-url">
                  {qrUrl}
                </code>
                <button class="btn small" disabled={busy} onClick={() => void startLoginFlow()}>
                  {busyKind === 'login' ? '获取中…' : '重新获取二维码'}
                </button>
              </div>
            )}
            <div class="bili-qr-hint">{qrRenderFailed ? '链接与登录轮询仍然有效，确认后会自动继续导入' : '使用B站App「扫一扫」登录，确认后自动继续导入'}</div>
            <div class="bili-qr-status">{qrStatus}</div>
          </div>
        )}
      </div>
    </div>
  )
}
