import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { AppSettingsInfo } from '../../shared/bridge'
import { formatStamp } from '../../shared/format'
import { ProviderPanel, type ProviderPanelProps } from './ProviderPanel'
import { AboutPanel } from './AboutPanel'
import type { UpdatePanelProps } from './UpdatePanel'
import type { SessionState } from './TopBar'
import { OWN_ACCOUNT_HINT } from './TopBar'
import { Colonnade } from '../ui/Colonnade'
import { PageHeader } from './PageHeader'
import { Dialog } from '../ui/Dialog'

export interface SettingsPanelProps {
  settings: AppSettingsInfo | null
  session: SessionState
  /** Local session metadata (savedAt/JWT exp) shown under the account block. */
  sessionInfo: { savedAt: string | null; expiresAt: number | null }
  sessionBusy: boolean
  /** 批4: per-domain load failure — surfaced with a retry instead of eternal blank. */
  loadError?: { providers: string | null; settings: string | null }
  /** 批4: retry both config loads. 批6 (H21): 可返回 Promise——按钮据此在途禁用。 */
  onRetryLoad?: () => void | Promise<void>
  /** B站 session for the parallel account row (null = not read yet). */
  biliSession?: 'logged_in' | 'logged_out' | null
  /** 批6 (H21): 可返回 Promise——按钮据此置灰 + 省略号（连点打两次 logout IPC）。 */
  onBiliLogout?: () => void | Promise<void>
  onLogin: () => void
  onLogout: () => void
  providers: ProviderPanelProps['providers']
  providerBusy: boolean
  onSaveProvider: ProviderPanelProps['onSave']
  onRemoveProvider: ProviderPanelProps['onRemove']
  onTestProvider?: ProviderPanelProps['onTest']
  providerTestResult?: ProviderPanelProps['testResult']
  /** 批6: connection probe in flight — the test button disables. */
  providerTestBusy?: boolean
  onSetCacheDir: (dir: string) => void
  /** C10: open the folder picker; result arrives via chosenCacheDir.
      批6 (H21): 可返回 Promise——按钮据此置灰 + 省略号（连点弹两个原生选择框）。 */
  onChooseCacheDir?: () => void | Promise<void>
  /** C10: path picked in the folder dialog, for the draft input. */
  chosenCacheDir?: string | null
  onSetTheme: (theme: 'auto' | 'light' | 'dark') => void
  /** C3: migration in flight — the button disables and shows progress. */
  libraryBusy?: boolean
  migrationProgress?: { copied: number; total: number } | null
  /** 批5: a finished migration keeps a persistent restart notice on screen. */
  libraryMigrated?: boolean
  onChooseLibrary: () => void
  /** 批6 (D4): 资料库备份导出——busy 三件套与在跑守卫同其它慢操作按钮。 */
  backupBusy?: boolean
  onExportLibraryBackup?: () => void
  onOpenPath: (kind: 'library' | 'cache' | 'exports' | 'logs') => void
  /** 声明批6: 打开测试期反馈表（地址在 main 侧，无参 IPC）。 */
  onOpenFeedback?: () => void
  /** 2026-09-21: 打开作者的 GitHub 主页（地址在 main 侧，无参 IPC）。 */
  onOpenAuthor?: () => void
  /** 2026-09-30: 「关于与声明」里的手动更新检查（未接线时整块不渲染）。 */
  update?: UpdatePanelProps
}

const SESSION_LABELS: Record<SessionState, string> = {
  logged_in: '已登录 CAS',
  expired: '已过期（请重新登录）',
  logged_out: '未登录'
}

function formatSessionInfo(info: SettingsPanelProps['sessionInfo'], session: SessionState): string | null {
  // 批5: an expired session must not present its past deadline as still valid.
  if (info.expiresAt != null) {
    // 批7 (T48): 与其它时间线同一实现（此前这里是无 locale 无选项的
    // toLocaleString()，输出随系统区域变化）。
    const when = formatStamp(info.expiresAt)
    return session === 'expired' ? `会话已于 ${when} 过期，请重新登录` : `会话有效期至 ${when}`
  }
  if (info.savedAt != null) return `会话保存于 ${formatStamp(info.savedAt)}（有效期未知）`
  return null
}

const THEME_OPTIONS: Array<{ value: 'auto' | 'light' | 'dark'; label: string }> = [
  { value: 'auto', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' }
]

/** Settings page (U3): account, providers, library/cache location, theme. */
export function SettingsPanel(props: SettingsPanelProps): JSX.Element {
  const [cacheDraft, setCacheDraft] = useState(props.settings?.cacheDir ?? '')
  // C10: a picked folder fills the draft once (effect, not render-phase set).
  useEffect(() => {
    if (props.chosenCacheDir != null) setCacheDraft(props.chosenCacheDir)
  }, [props.chosenCacheDir])
  // P6 (2026-09-05): settings load async after the first paint — with the
  // settings tab restored as the initial tab the draft would stay blank and
  // read as «no cache dir configured». Refreshes only fire after a settings
  // write, so overwriting the draft here never races active editing.
  useEffect(() => {
    if (props.settings?.cacheDir != null) setCacheDraft(props.settings.cacheDir)
  }, [props.settings?.cacheDir])
  // C4: logout needs a confirmation — it clears the whole working context.
  const [pendingLogout, setPendingLogout] = useState(false)
  // 批7 (P27): 资料库迁移同一个闸门——「浏览…」与任务缓存那行的无害同名按钮
  // 掩盖了「整库迁移 + 需重启」的重量，选中目录即 migrateLibrary。先确认再走
  // 原生选择框（与退出登录/删除 Provider/清空任务同一形制）。
  const [pendingMigrate, setPendingMigrate] = useState(false)
  // 批6 (H21, plan 2026-09-28): 三个慢操作按钮补 busy 三件套（文案省略号 +
  // disabled + hook 侧 in-flight 守卫——ref 守同 tick 连点，state 只管视觉）。
  // 「重试」连点会打两轮 providers.list + settings.get；「退出登录」连点会打两次
  // bilibili.logout；「浏览…」连点会弹两个原生文件夹选择框。
  const [retryBusy, setRetryBusy] = useState(false)
  const retryBusyRef = useRef(false)
  const [biliLogoutBusy, setBiliLogoutBusy] = useState(false)
  const biliLogoutBusyRef = useRef(false)
  const [cacheDirBusy, setCacheDirBusy] = useState(false)
  const cacheDirBusyRef = useRef(false)
  const runBusy = (run: () => void | Promise<void>, done: () => void): void => {
    void (async () => {
      try {
        await run()
      } finally {
        done()
      }
    })()
  }
  const onRetryLoad = (): void => {
    if (props.onRetryLoad == null || retryBusyRef.current) return
    retryBusyRef.current = true
    setRetryBusy(true)
    runBusy(props.onRetryLoad, () => {
      retryBusyRef.current = false
      setRetryBusy(false)
    })
  }
  const onBiliLogout = (): void => {
    if (props.onBiliLogout == null || biliLogoutBusyRef.current) return
    biliLogoutBusyRef.current = true
    setBiliLogoutBusy(true)
    runBusy(props.onBiliLogout, () => {
      biliLogoutBusyRef.current = false
      setBiliLogoutBusy(false)
    })
  }
  const onChooseCacheDir = (): void => {
    if (props.onChooseCacheDir == null || cacheDirBusyRef.current) return
    cacheDirBusyRef.current = true
    setCacheDirBusy(true)
    runBusy(props.onChooseCacheDir, () => {
      cacheDirBusyRef.current = false
      setCacheDirBusy(false)
    })
  }
  return (
    <section class="settings-panel">
      <PageHeader title="设置" />

      {/* 批4: 加载失败不再是永远的空白/«…»——显式错误行 + 重试。 */}
      {(props.loadError?.providers != null || props.loadError?.settings != null) && props.onRetryLoad != null && (
        <div class="settings-load-error" role="alert" data-testid="settings-load-error">
          <span>
            部分设置加载失败：{[props.loadError.providers, props.loadError.settings].filter((s): s is string => s != null).join('；')}
          </span>
          <button class="btn small" onClick={onRetryLoad} disabled={retryBusy}>
            {retryBusy ? '重试中…' : '重试'}
          </button>
        </div>
      )}

      {/* 批3 (plan 2026-09-22-wide-screen-blank-space)：Provider 块前置为两栏第一格——
         没有绑定的 Provider 整个应用不可用，它是设置页最常被访问的块；DOM 顺序即
         阅读顺序（宽屏两栏的 Z 序从它开始），窄屏回落单列顺序不变。 */}
      <section class="settings-block">
        <ProviderPanel providers={props.providers} busy={props.providerBusy} onSave={props.onSaveProvider} onRemove={props.onRemoveProvider} onTest={props.onTestProvider} testResult={props.providerTestResult} testBusy={props.providerTestBusy} />
      </section>

      <section class="settings-block">
        <h3>账号</h3>
        <div class="settings-row">
          {/* A7 (plan 2026-09-13): same dot as the topbar's CAS badge — the two
              surfaces showed the same account state with different marks. */}
          <span class={`session-badge ${props.session}`}>
            <span class="badge-dot" />
            {SESSION_LABELS[props.session]}
          </span>
          {props.session === 'logged_in' ? (
            <button class="btn" onClick={() => setPendingLogout(true)}>
              退出登录
            </button>
          ) : (
            <button class="btn primary" onClick={props.onLogin} disabled={props.sessionBusy}>
              {props.sessionBusy ? '登录中…' : '登录 CAS'}
            </button>
          )}
        </div>
        {props.session !== 'logged_out' && (
          <div class="settings-row">
            <span class="msg">{formatSessionInfo(props.sessionInfo, props.session) ?? ''}</span>
          </div>
        )}
        {/* 批1 双源并列: both accounts are managed in one place. */}
        <div class="settings-row" data-testid="bili-account-settings">
          <span class={`session-badge bili ${props.biliSession === 'logged_in' ? 'logged_in' : 'logged_out'}`}>
            <span class="badge-dot" />
            B站·{props.biliSession === 'logged_in' ? '已登录' : '未登录'}
          </span>
          {props.biliSession === 'logged_in' && props.onBiliLogout != null && (
            <button class="btn" onClick={onBiliLogout} disabled={biliLogoutBusy}>
              {biliLogoutBusy ? '退出中…' : '退出登录'}
            </button>
          )}
        </div>
        {/* 声明批5: 账号风险的常驻说明。首启闸门里已经说过一次，但账号是随时会被
            重新登录/切换的东西，放在账号块里才有人回头看。与徽标 title 同源。 */}
        <p class="about-note" data-testid="account-risk-note">
          {OWN_ACCOUNT_HINT}：使用第三方工具访问学校平台，可能触发学校的访问限制或临时锁定，请先确认用法符合学校规定。
        </p>
      </section>

      <section class="settings-block">
        <h3>资料库与缓存位置</h3>
        <div class="settings-row">
          <span class="settings-label">资料库</span>
          {/* 批5: «加载中…» beats a bare «…» — the two states must not look alike. */}
          <code class="settings-path" title={props.settings?.libraryRoot ?? ''}>
            {props.settings == null ? '加载中…' : (props.settings.libraryRoot != null && props.settings.libraryRoot !== '' ? props.settings.libraryRoot : '—')}
          </code>
          <button
            class="btn small"
            data-testid="library-migrate"
            onClick={() => setPendingMigrate(true)}
            disabled={props.libraryBusy === true}
          >
            {/* 批7 (P27): 标签从「浏览…」改为「迁移到…」——与任务缓存那行的无害
                「浏览…」消歧，按钮自己说出动作的重量。busy 仍是唯一形态（省略号
                文案 + disabled，在途守卫在 hook 侧）。 */}
            {props.libraryBusy === true ? '迁移中…' : '迁移到…'}
          </button>
          <button class="btn small" onClick={() => props.onOpenPath('library')}>
            打开
          </button>
        </div>
        {/* 批6 (D4): 备份是独立入口——迁移不产 .bak 快照（靠源库兜底），
            要「另存一份库」在这里。只备份数据库文件，附件不在内。 */}
        <div class="settings-row">
          <span class="settings-label">资料库备份</span>
          {props.onExportLibraryBackup != null && (
            <button
              class="btn small"
              data-testid="export-library-backup"
              onClick={props.onExportLibraryBackup}
              disabled={props.backupBusy === true}
            >
              {props.backupBusy === true ? '备份中…' : '备份资料库…'}
            </button>
          )}
        </div>
        {/* 终审修复波 B4: 备份口径必须活在用户做选择的位置——只备份数据库文件、
            附件不在内、暂无还原入口，此前只写在代码注释里（AGENTS 声明层纪律）。
            与按钮同条件渲染：没有备份入口的旧调用面不出现孤儿提示。 */}
        {props.onExportLibraryBackup != null && (
          <p class="msg" data-testid="export-library-backup-hint">
            仅备份数据库文件（课程/任务/笔记记录）；关键帧与 PPT 等附件不在内，暂不支持从备份还原。
          </p>
        )}
        {props.migrationProgress != null && (
          <p class="msg">
            正在复制附件 {props.migrationProgress.copied}/{props.migrationProgress.total} …请勿关闭应用
          </p>
        )}
        {/* 批5: 迁移完成的关键动作（重启）不再只活在 3.5s toast 里。 */}
        {props.libraryMigrated === true && (
          <p class="msg migration-restart" data-testid="migration-restart-notice">
            资料库已迁移，重启应用后生效——重启前已打开的资料库仍是旧位置。
          </p>
        )}
        <div class="settings-row">
          <span class="settings-label">任务缓存</span>
          <input class="qa-input" value={cacheDraft} placeholder="留空使用默认（资料库\\cache）" onInput={(e) => setCacheDraft((e.target as HTMLInputElement).value)} />
          {props.onChooseCacheDir != null && (
            <button class="btn small" onClick={onChooseCacheDir} disabled={cacheDirBusy}>
              {cacheDirBusy ? '浏览中…' : '浏览…'}
            </button>
          )}
          {/* 批5: dirty 检查——值未变时禁用保存，按钮自身即是「已保存」的确认。 */}
          <button
            class="btn small"
            disabled={props.settings == null || cacheDraft.trim() === (props.settings.cacheDir ?? '').trim()}
            title={props.settings == null ? '设置加载中…' : undefined}
            onClick={() => props.onSetCacheDir(cacheDraft.trim())}
          >
            保存
          </button>
          <button class="btn small" onClick={() => props.onOpenPath('cache')}>
            打开
          </button>
        </div>
        <div class="settings-row">
          <span class="settings-label">笔记导出</span>
          <button class="btn small" onClick={() => props.onOpenPath('exports')}>
            打开导出目录
          </button>
        </div>
        <div class="settings-row">
          <span class="settings-label">日志</span>
          <button class="btn small" onClick={() => props.onOpenPath('logs')}>
            打开日志目录
          </button>
        </div>
      </section>

      <section class="settings-block">
        <h3>外观</h3>
        <div class="settings-row">
          <span class="settings-label">主题</span>
          {/* 批5: settings 未加载完成前禁用，防「跟随系统→深色」闪变误读为被重置。 */}
          <select
            class="qa-input theme-select"
            value={props.settings?.theme ?? 'auto'}
            disabled={props.settings == null}
            title={props.settings == null ? '设置加载中…' : undefined}
            onChange={(e) => props.onSetTheme((e.target as HTMLSelectElement).value as 'auto' | 'light' | 'dark')}
          >
            {THEME_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* 声明批3: 常驻的「关于与声明」——首启闸门是一次性的，这里是随时可查的那一半。 */}
      <AboutPanel version={props.settings?.version} onOpenFeedback={props.onOpenFeedback} onOpenAuthor={props.onOpenAuthor} update={props.update} />

      <footer class="settings-footer">
        <Colonnade size={18} />
        <span>止于至善{props.settings?.version != null ? ` · v${props.settings.version}` : ''}</span>
      </footer>

      <Dialog
        open={pendingLogout}
        title="退出登录？"
        message="将清除本机保存的学校会话；课程收藏与已生成的笔记保留，重新登录后即可继续。"
        confirmLabel="退出"
        danger
        onConfirm={() => {
          setPendingLogout(false)
          props.onLogout()
        }}
        onCancel={() => setPendingLogout(false)}
      />

      {/* 批7 (P27): 迁移确认——四件可核对的事实：复制全部数据、需重启、旧库保留
          作兜底、暂无还原入口。与备份提示（「暂不支持从备份还原」）同一口径：
          还原类能力一个都没有，就不许让用户以为有。
          批7 审查回补（声明层纪律「只写能核对的事实」）：文案原写「移动」，但
          main 侧 migrateLibrary 是**复制**语义（library/migrate.ts:4-8 自述
          'copy db + attachments … The source directory is never written to'；
          :70 db.backup、:89 cp 递归复制附件、:96-98 回滚只删目标；
          ipc.ts:1053 只重写 userData 指针）——旧库原样保留才可能有「兜底」，
          「移动」既无源码依据又与同句自相矛盾，故订正为「复制到」。 */}
      <Dialog
        open={pendingMigrate}
        title="迁移资料库到新位置？"
        message="将把资料库的全部数据（课程、任务、笔记记录，以及关键帧、PPT 等附件）复制到新选择的位置，完成后需要重启应用才能生效。旧资料库会保留作兜底，重启前仍在使用旧位置；暂时不支持从新位置还原回旧位置。"
        confirmLabel="选择新位置"
        onConfirm={() => {
          setPendingMigrate(false)
          props.onChooseLibrary()
        }}
        onCancel={() => setPendingMigrate(false)}
      />
    </section>
  )
}
