import { describe, expect, it, vi } from 'vitest'
import { CourseTree } from '../../src/renderer/components/CourseTree'
import { mount, click } from '../helpers/preact'
import type { CourseTreeInfo } from '../../src/shared/bridge'

const TREE: CourseTreeInfo[] = [
  { id: 'c1', name: '数据结构', term: '2026秋', lessons: [{ id: 'l1', title: '第1讲 绪论', hasNote: true }, { id: 'l2', title: '第2讲 线性表', hasNote: false }] },
  { id: 'c2', name: '操作系统', term: '2026秋', lessons: [] }
]

/** Required C2/C4 props, inert for the base tests. */
function mineDefaults(overrides: { sameCourseIds?: ReadonlySet<string>; onToggleMine?: (id: string, mine: boolean) => void } = {}): {
  sameCourseIds: ReadonlySet<string>
  onToggleMine: (id: string, mine: boolean) => void
} {
  return { sameCourseIds: new Set<string>(), onToggleMine: () => undefined, ...overrides }
}

describe('CourseTree', () => {
  it('renders courses and lessons with hasNote badges', () => {
    const host = mount(<CourseTree tree={TREE} selectedLesson="" searching={false} expanded={new Set(['c1', 'c2'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />)
    const heads = host.querySelectorAll('.course-head')
    expect(heads).toHaveLength(2)
    expect(heads[0]!.textContent).toContain('数据结构')
    const monograms = host.querySelectorAll('.course-mono')
    expect(monograms).toHaveLength(2)
    expect(monograms[0]!.textContent).toBe('数')
    const rows = host.querySelectorAll('.lesson-row:not(.empty)')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.querySelector('.badge')?.textContent).toContain('已处理')
    expect(rows[1]!.querySelector('.badge')?.textContent).toContain('未处理')
  })

  it('fires onToggle when a collapsed course header is clicked', () => {
    const onToggle = vi.fn()
    const host = mount(<CourseTree tree={TREE} selectedLesson="" searching={false} expanded={new Set(['c2'])} onToggle={onToggle} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />)
    expect(host.querySelectorAll('.lesson-row:not(.empty)')).toHaveLength(0)
    click(host.querySelector('.course-head'))
    expect(onToggle).toHaveBeenCalledWith('c1')
  })

  it('highlights the selected lesson row', () => {
    const host = mount(<CourseTree tree={TREE} selectedLesson="l2" searching={false} expanded={new Set(['c1', 'c2'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />)
    const selected = host.querySelector('.lesson-row.selected')
    expect(selected?.textContent).toContain('第2讲 线性表')
  })

  // 批C 最初把在途时的按钮整颗卸载；批6 (H21, plan 2026-09-28) 按 AGENTS busy
  // 纪律改回 disabled + 省略号（「卸载控件」是约定之外的第三种 busy 形态——用户
  // 看不到正在发生什么，也理解不了按钮为什么不见了）。这条用例跟着改钉新形态。
  it('shows the in-flight harvest state with the button disabled (批C + 批6 H21)', () => {
    const onHarvest = vi.fn()
    const host = mount(
      <CourseTree
        tree={TREE}
        selectedLesson=""
        searching={false}
        expanded={new Set(['c2'])}
        harvestInflight={new Set(['c2'])}
        onToggle={() => undefined}
        onSelect={() => undefined}
        onHarvestLessons={onHarvest}
        {...mineDefaults()}
      />
    )
    const emptyRow = host.querySelector('.lesson-row.empty')
    expect(emptyRow?.textContent).toContain('正在抓取课时目录')
    const button = emptyRow?.querySelector<HTMLButtonElement>('button')
    expect(button?.textContent).toBe('抓取中…')
    expect(button?.disabled).toBe(true)
    click(button ?? null)
    expect(onHarvest).not.toHaveBeenCalled()
  })

  it('批6 (H21): 空闲时抓取按钮可点，文案如常', () => {
    const onHarvest = vi.fn()
    const host = mount(
      <CourseTree
        tree={TREE}
        selectedLesson=""
        searching={false}
        expanded={new Set(['c2'])}
        onToggle={() => undefined}
        onSelect={() => undefined}
        onHarvestLessons={onHarvest}
        {...mineDefaults()}
      />
    )
    const button = host.querySelector<HTMLButtonElement>('.lesson-row.empty button')
    expect(button?.textContent).toBe('抓取课时目录')
    expect(button?.disabled).toBe(false)
    click(button ?? null)
    expect(onHarvest).toHaveBeenCalledWith('c2')
  })

  it('fires onSelect with the lesson id', () => {
    const onSelect = vi.fn()
    const host = mount(<CourseTree tree={TREE} selectedLesson="" searching={false} expanded={new Set(['c1', 'c2'])} onToggle={() => undefined} onSelect={onSelect} onHarvestLessons={() => undefined} {...mineDefaults()} />)
    click(host.querySelector('.lesson-row'))
    expect(onSelect).toHaveBeenCalledWith('l1')
  })

  it('shows an empty hint when there are no courses', () => {
    const host = mount(<CourseTree tree={[]} selectedLesson="" searching={false} expanded={new Set(['c1', 'c2'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />)
    expect(host.textContent).toContain('暂无课程')
  })

  it('offers the harvest action on a course without lessons (V1.3)', () => {
    const onHarvestLessons = vi.fn()
    const host = mount(<CourseTree tree={TREE} selectedLesson="" searching={false} expanded={new Set(['c1', 'c2'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={onHarvestLessons} {...mineDefaults()} />)
    const harvestButton = host.querySelector('.lesson-row.empty button')
    expect(harvestButton?.textContent).toContain('抓取课时目录')
    click(harvestButton)
    expect(onHarvestLessons).toHaveBeenCalledWith('c2')
  })

  it('shows the teacher/times/classroom sub line and 同课 badge (C3/C4)', () => {
    const enriched: CourseTreeInfo[] = [
      { id: 'c1', name: 'C++程序设计', term: '2026-2027', courTimes: '周一 第3-4节', classroom: '中山-312', subjCode: 'CS101', lessons: [] },
      { id: 'c9', name: 'C++程序设计（李骏扬班）', term: '2026-2027', subjCode: 'CS101', lessons: [] }
    ]
    const host = mount(
      <CourseTree
        tree={enriched}
        selectedLesson=""
        searching={false}
        expanded={new Set()}
        onToggle={() => undefined}
        onSelect={() => undefined}
        onHarvestLessons={() => undefined}
        {...mineDefaults({ sameCourseIds: new Set(['c9']) })}
      />
    )
    const subs = host.querySelectorAll('.course-sub')
    expect(subs[0]!.textContent).toBe('周一 第3-4节 · 中山-312 · 2026-2027')
    expect(host.querySelector('.badge.same')?.textContent).toContain('同课')
  })

  it('pins and unpins via the star button (C2)', () => {
    const onToggleMine = vi.fn()
    const pinned: CourseTreeInfo[] = [{ ...TREE[0]!, isMine: true }]
    const host = mount(
      <CourseTree
        tree={pinned}
        selectedLesson=""
        searching={false}
        expanded={new Set()}
        onToggle={() => undefined}
        onSelect={() => undefined}
        onHarvestLessons={() => undefined}
        {...mineDefaults({ onToggleMine })}
      />
    )
    const pin = host.querySelector('.pin-btn')
    expect(pin?.classList.contains('pinned')).toBe(true)
    expect(pin?.getAttribute('aria-pressed')).toBe('true')
    expect(pin?.querySelector('svg')).not.toBeNull()
    click(pin)
    expect(onToggleMine).toHaveBeenCalledWith('c1', false)
  })
})

// 批4 (plan 2026-10-18-ux-audit-remediation, P4)：紧凑行变体——「我的学习」组内
// 专用，与「全部课程」的默认行区分密度（副行让位 / 字徽不渲染 / 徽标收 dot）。
describe('CourseTree 批4 P4: 紧凑行变体', () => {
  const RICH: CourseTreeInfo[] = [
    {
      id: 'c1',
      name: '电子电路及系统I课程设计',
      term: '2026-2027',
      teacher: '王辰星',
      courTimes: '周一 第3-4节',
      classroom: '中山-312',
      lessons: [
        { id: 'l1', title: '第1讲 绪论', hasNote: true },
        { id: 'l2', title: '第2讲 线性表', hasNote: false }
      ]
    }
  ]

  it('收起态不渲染副行与字徽（名全显优先），展开态副行回来', () => {
    const collapsed = mount(
      <CourseTree tree={RICH} compact selectedLesson="" searching={false} expanded={new Set()} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />
    )
    expect(collapsed.querySelector('.course-sub')).toBeNull()
    expect(collapsed.querySelector('.course-mono')).toBeNull()
    const expanded = mount(
      <CourseTree tree={RICH} compact selectedLesson="" searching={false} expanded={new Set(['c1'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />
    )
    expect(expanded.querySelector('.course-sub')?.textContent).toBe('王辰星 · 周一 第3-4节 · 中山-312 · 2026-2027')
    // 字徽的让位是永久的（它与左侧学科色条、课名首字重复）——展开也不回来。
    expect(expanded.querySelector('.course-mono')).toBeNull()
  })

  it('默认行保持副行常显 + 字徽渲染（两档密度由此区分）', () => {
    const host = mount(
      <CourseTree tree={RICH} selectedLesson="" searching={false} expanded={new Set()} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />
    )
    expect(host.querySelector('.course-sub')?.textContent).toBe('王辰星 · 周一 第3-4节 · 中山-312 · 2026-2027')
    expect(host.querySelector('.course-mono')?.textContent).toBe('电')
  })

  it('紧凑行 lesson 徽标收 dot（.badge-dot 单一定义），颜色语义与全文进 title', () => {
    const host = mount(
      <CourseTree tree={RICH} compact selectedLesson="" searching={false} expanded={new Set(['c1'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />
    )
    const dots = [...host.querySelectorAll('.lesson-row .badge-dot')]
    expect(dots).toHaveLength(2)
    expect(dots[0]!.classList.contains('ok')).toBe(true)
    expect(dots[0]!.getAttribute('title')).toBe('已处理')
    expect(dots[0]!.textContent).toBe('')
    expect(dots[1]!.classList.contains('ok')).toBe(false)
    expect(dots[1]!.getAttribute('title')).toBe('未处理')
    // 默认行仍是文字药丸。
    const plain = mount(
      <CourseTree tree={RICH} selectedLesson="" searching={false} expanded={new Set(['c1'])} onToggle={() => undefined} onSelect={() => undefined} onHarvestLessons={() => undefined} {...mineDefaults()} />
    )
    const badges = [...plain.querySelectorAll('.lesson-row .badge')]
    expect(badges[0]!.textContent).toContain('已处理')
    expect(badges[1]!.textContent).toContain('未处理')
    expect(plain.querySelector('.lesson-row .badge-dot')).toBeNull()
  })
})

// 批6 (H21, plan 2026-09-28): 收藏星标连点发两次 school.setMine。现在按钮在
// onToggleMine 返回的 Promise 落定前禁用 + hook 侧 in-flight 守卫。
describe('CourseTree 批6 H21: 收藏星标的在途态', () => {
  it('星标在途时禁用，同 tick 连点只发一次 IPC', async () => {
    const gate: { settle?: () => void } = {}
    const onToggleMine = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          gate.settle = resolve
        })
    )
    const host = mount(
      <CourseTree
        tree={TREE}
        selectedLesson=""
        searching={false}
        expanded={new Set(['c1'])}
        onToggle={() => undefined}
        onSelect={() => undefined}
        onHarvestLessons={() => undefined}
        {...mineDefaults({ onToggleMine })}
      />
    )
    const star = host.querySelector<HTMLButtonElement>('.pin-btn')
    click(star)
    click(star)
    await vi.waitFor(() => expect(onToggleMine).toHaveBeenCalledTimes(1))
    expect(onToggleMine).toHaveBeenCalledWith('c1', true)
    expect(star?.disabled).toBe(true)
    gate.settle?.()
    await vi.waitFor(() => expect(star?.disabled).toBe(false))
  })
})
