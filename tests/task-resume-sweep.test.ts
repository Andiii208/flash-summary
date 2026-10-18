import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { ensureLibraryLayout } from '../src/main/library/paths'
import { openDatabase, type Db } from '../src/main/db/open'
import { sweepInterruptedTasks, INTERRUPTED_REASON } from '../src/main/tasks/resume-sweep'
import { resolveResumeStage } from '../src/main/tasks/resume'
import { createContext } from '../src/main/app-context'
import type { Cryptor } from '../src/main/auth/session-crypto'

/**
 * 批2 (plan 2026-10-18, P18 · D1=A): 启动恢复 sweep 的钉住测试。
 *
 * 用户原话④「排队转写好像是假的」的根因：串行队列是进程内存态，重启后 DB
 * 里的非终态行没有任何同步点，永远停在「排队中」。sweep 在启动时把这些行
 * 如实标为 failed——**当前 stage 原样写进 failed_stage** 是「重试不丢进度」
 * 的前提（resumeDecisionFor 只对 failed_stage 非空降级），这里逐条钉住。
 */

const stubCryptor: Cryptor = {
  isAvailable: () => true,
  encryptString: (plain) => Buffer.from(plain),
  decryptString: (buf) => buf.toString('utf8')
}

interface TaskRow {
  state: string
  failed_stage: string | null
  error_message: string | null
  error_kind: string | null
}

function makeDbLibrary(): { db: Db; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'seu-summary-sweep-'))
  ensureLibraryLayout(root)
  return { db: openDatabase(join(root, 'app.db')), root }
}

function seedCourseAndLesson(db: Db): void {
  db.prepare("INSERT INTO courses (id, name, fetched_at) VALUES ('c1', '课程', '2026-10-18T00:00:00Z')").run()
  db.prepare("INSERT INTO lessons (id, course_id, title, fetched_at) VALUES ('l1', 'c1', '第1讲', '2026-10-18T00:00:00Z')").run()
}

function seedTask(db: Db, id: string, state: string): void {
  db.prepare("INSERT INTO tasks (id, lesson_id, state, created_at, updated_at) VALUES (?, 'l1', ?, '2026-10-18T00:00:00Z', '2026-10-18T00:00:00Z')").run(id, state)
}

function taskRow(db: Db, id: string): TaskRow {
  return db.prepare('SELECT state, failed_stage, error_message, error_kind FROM tasks WHERE id = ?').get(id) as TaskRow
}

describe('启动恢复 sweep（批2 P18 · D1=A 诚实失败）', () => {
  it('把每个非终态行标记为 failed，并把它正在跑的 stage 原样写进 failed_stage', () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-run', 'transcribing')
    seedTask(db, 't-dl', 'downloading_video')
    seedTask(db, 't-pending', 'pending')

    const swept = sweepInterruptedTasks(db)

    expect([...swept].sort()).toEqual(['t-dl', 't-pending', 't-run'])
    // 「重试不丢进度」的前提：failed_stage = 行正在跑的 stage，resumeDecisionFor
    // 只对 failed_stage 非空的任务走 resolveResumeStage 降级续跑。
    expect(taskRow(db, 't-run')).toMatchObject({ state: 'failed', failed_stage: 'transcribing' })
    expect(taskRow(db, 't-dl')).toMatchObject({ state: 'failed', failed_stage: 'downloading_video' })
    // 用户可见的失败原因如实地说是「中断」，不谎称「已取消」（kind 留空）。
    expect(taskRow(db, 't-run').error_message).toBe(INTERRUPTED_REASON)
    expect(taskRow(db, 't-run').error_kind).toBeNull()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it("pending 行没有阶段可写（CHECK 不接受 'pending'），failed_stage 落 NULL", () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-pending', 'pending')

    sweepInterruptedTasks(db)

    // 与 cancelById 同款口径：'pending' 不是流水线阶段，写 NULL——它本就什么都
    // 没跑，重试从 fetching_course 开始是正确语义（resumeDecisionFor 的早退）。
    expect(taskRow(db, 't-pending')).toMatchObject({ state: 'failed', failed_stage: null })
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('终态行原样不动（succeeded / 已有失败信息不被覆盖）', () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-ok', 'succeeded')
    db.prepare("INSERT INTO tasks (id, lesson_id, state, failed_stage, error_message, created_at, updated_at) VALUES ('t-bad', 'l1', 'failed', 'summarizing', 'provider timeout', '2026-10-18T00:00:00Z', '2026-10-18T00:00:00Z')").run()

    expect(sweepInterruptedTasks(db)).toEqual([])

    expect(taskRow(db, 't-ok').state).toBe('succeeded')
    expect(taskRow(db, 't-bad')).toMatchObject({ state: 'failed', failed_stage: 'summarizing', error_message: 'provider timeout' })
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('不清除签名直链交接——中断不是取消，新鲜 URL 还能被续跑复用（D1=A 与 cancelTask 的分界）', () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-fetch', 'fetching_course')
    db.prepare("INSERT INTO task_stage_outputs (task_id, stage, output_json) VALUES ('t-fetch', 'fetching_course', ?)").run(
      JSON.stringify({ teacherStreamUrl: 'https://vod/t.mp4?auth_key=x', screenStreamUrl: 'https://vod/s.mp4?auth_key=y', harvestedAt: new Date().toISOString() })
    )

    sweepInterruptedTasks(db)

    const handoff = db.prepare('SELECT COUNT(*) AS n FROM task_stage_outputs WHERE task_id = ? AND stage = ?').get('t-fetch', 'fetching_course') as { n: number }
    expect(handoff.n).toBe(1)
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('重试不丢进度：sweep 之后断点续跑从失败 stage 开始（产物在，不降级）', () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-run', 'transcribing')
    const audioPath = join(root, 'audio.m4a')
    writeFileSync(audioPath, 'audio bytes')
    db.prepare("INSERT INTO task_stage_outputs (task_id, stage, output_json) VALUES ('t-run', 'extracting_audio', ?)").run(
      JSON.stringify({ audioPath })
    )

    const sweptFailedStage = taskRow(db, 't-run') // pre-sweep sanity: row is mid-pipeline
    expect(sweptFailedStage.state).toBe('transcribing')
    sweepInterruptedTasks(db)

    // resumeDecisionFor（ipc.ts）只对 failed && failed_stage != null 走降级；
    // 这里直接钉住降级器的答案：产物在 → 从 transcribing 原档续跑。
    const decision = resolveResumeStage(db, 't-run', 'transcribing')
    expect(decision).toEqual({ stage: 'transcribing', note: '' })
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('产物缺失时降级到生产它的 stage（failed_stage 是降级起点，不是盲目原档续跑）', () => {
    const { db, root } = makeDbLibrary()
    seedCourseAndLesson(db)
    seedTask(db, 't-run', 'transcribing')
    // 上游产物在（视频流完整），但抽音产物被 24h 清扫回收——续跑应降到
    // extracting_audio 重抽，而不是从 transcribing 原档跑（那是死循环）。
    const teacherPath = join(root, 'teacher.mp4')
    writeFileSync(teacherPath, 'video bytes')
    writeFileSync(`${teacherPath}.ok`, '')
    db.prepare("INSERT INTO task_stage_outputs (task_id, stage, output_json) VALUES ('t-run', 'downloading_video', ?)").run(
      JSON.stringify({ teacherPath, screenPath: join(root, 'screen.mp4') })
    )
    db.prepare("INSERT INTO task_stage_outputs (task_id, stage, output_json) VALUES ('t-run', 'extracting_audio', ?)").run(
      JSON.stringify({ audioPath: join(root, 'gone.m4a') })
    )

    sweepInterruptedTasks(db)

    const decision = resolveResumeStage(db, 't-run', 'transcribing')
    expect(decision.stage).toBe('extracting_audio')
    expect(decision.note).toContain('失败阶段（transcribing）')
    db.close()
    rmSync(root, { recursive: true, force: true })
  })

  it('启动接线生效：走真实 createContext 之后，非终态行已经不在了', () => {
    // 与签名直链清扫 / 孤儿附件清扫同款纪律：测的不是函数本身（上面几条测过
    // 了），而是它真的挂在启动路径上——一个从没被调用的 sweep 等于没写。
    const root = mkdtempSync(join(tmpdir(), 'seu-summary-sweep-boot-'))
    const opts = { libraryRoot: root, userDataDir: join(root, 'userdata'), cryptor: stubCryptor }
    const first = createContext(opts)
    seedCourseAndLesson(first.db)
    seedTask(first.db, 't-stuck', 'transcribing')
    seedTask(first.db, 't-queued', 'pending')
    first.db.close()

    // Second boot = the real startup path (createContext is index.ts's first
    // context call inside whenReady).
    const second = createContext(opts)
    expect(taskRow(second.db, 't-stuck')).toMatchObject({ state: 'failed', failed_stage: 'transcribing' })
    expect(taskRow(second.db, 't-queued')).toMatchObject({ state: 'failed', failed_stage: null })
    second.db.close()
    rmSync(root, { recursive: true, force: true })
  })
})
