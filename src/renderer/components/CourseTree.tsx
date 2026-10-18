import { useRef, useState } from 'preact/hooks'
import { ChevronDown, ChevronRight, GitBranch, Star, Trash2 } from 'lucide-preact'
import type { JSX } from 'preact'
import type { CourseTreeInfo } from '../../shared/bridge'
import { subjectInkVar } from '../../shared/subject-ink'
import { courseAvatarChar, courseSubLine } from '../../shared/course-display'
import { Dialog } from '../ui/Dialog'

export interface CourseTreeProps {
  tree: CourseTreeInfo[]
  selectedLesson: string
  /** Courses the user explicitly expanded; empty by default (all collapsed). */
  expanded: ReadonlySet<string>
  /** Non-empty while the user searches: matches render expanded regardless. */
  searching: boolean
  /** Same-subject sections of pinned courses, badged «同课» (C4). */
  sameCourseIds: ReadonlySet<string>
  /** 批C: courses whose «第N节课» catalog harvest is running. */
  harvestInflight?: ReadonlySet<string>
  /** 健康巡查 2026-09-12 批5: a course-map aggregation is in flight — every
   *  map button disables (aggregation can take seconds on large courses). */
  courseMapBusy?: boolean
  /** 批4 (P4): 紧凑行变体——「我的学习」组内专用（与「全部课程」区分密度）：
   *  副行只在展开时出现（名全显优先，副行让位）、字徽不渲染（与左侧学科色条
   *  和课名首字重复）、lesson 徽标收 dot。度量见 style.css 的 .course-tree.compact。 */
  compact?: boolean
  /** C6: remove an empty (never-processed) course. */
  onRemoveCourse?: (courseId: string) => void
  /** M4.1: open the course-level mind map dialog (决策点 D7 entry). */
  onCourseMap?: (courseId: string) => void
  onToggle: (courseId: string) => void
  onSelect: (lessonId: string) => void
  onHarvestLessons: (courseId: string) => void
  /** 批6 (H21): 可返回 Promise——星标据此在途禁用（连点发两次 setMine）。 */
  onToggleMine: (courseId: string, mine: boolean) => void | Promise<void>
}

/** Sidebar course → lesson tree with search, count chips, and note badges. */
export function CourseTree({
  tree,
  selectedLesson,
  expanded,
  searching,
  sameCourseIds,
  harvestInflight,
  courseMapBusy,
  compact = false,
  onRemoveCourse,
  onCourseMap,
  onToggle,
  onSelect,
  onHarvestLessons,
  onToggleMine
}: CourseTreeProps): JSX.Element {
  if (tree.length === 0) {
    return <p class="msg">{searching ? '没有匹配的课程' : '暂无课程，请先登录 CAS 刷新'}</p>
  }
  return (
    <div class={`course-tree${compact ? ' compact' : ''}`}>
      {tree.map((course) => (
        <CourseRow
          key={course.id}
          course={course}
          expanded={searching || expanded.has(course.id)}
          selectedLesson={selectedLesson}
          sameCourse={sameCourseIds.has(course.id)}
          inflight={harvestInflight?.has(course.id) ?? false}
          mapBusy={courseMapBusy ?? false}
          compact={compact}
          onRemoveCourse={onRemoveCourse}
          onCourseMap={onCourseMap}
          onToggle={onToggle}
          onSelect={onSelect}
          onHarvestLessons={onHarvestLessons}
          onToggleMine={onToggleMine}
        />
      ))}
    </div>
  )
}

interface CourseRowProps {
  course: CourseTreeInfo
  expanded: boolean
  selectedLesson: string
  sameCourse: boolean
  /** 批C: this course's catalog harvest is currently running. */
  inflight: boolean
  /** 健康巡查 2026-09-12 批5: a course-map aggregation is in flight. */
  mapBusy: boolean
  /** 批4 (P4): 紧凑行变体（我的学习组内）——见 CourseTreeProps.compact。 */
  compact: boolean
  /** C6: remove an empty course (propagated from CourseTree). */
  onRemoveCourse?: (courseId: string) => void
  onCourseMap?: (courseId: string) => void
  onToggle: (courseId: string) => void
  onSelect: (lessonId: string) => void
  onHarvestLessons: (courseId: string) => void
  /** 批6 (H21): 可返回 Promise——星标据此在途禁用（连点发两次 setMine）。 */
  onToggleMine: (courseId: string, mine: boolean) => void | Promise<void>
}

/** 批4 (P4): 课时徽标——紧凑行收成状态圆点（.badge-dot 单一定义 + ok 色），
 *  课时标题拿回 ~40px；全文进 title。默认行保持「已处理✓/未处理」药丸。 */
function LessonBadge({ hasNote, compact }: { hasNote: boolean; compact: boolean }): JSX.Element {
  if (compact) {
    return <span class={`badge-dot${hasNote ? ' ok' : ''}`} title={hasNote ? '已处理' : '未处理'} />
  }
  return <span class={`badge${hasNote ? ' ok' : ''}`}>{hasNote ? '已处理✓' : '未处理'}</span>
}

function CourseRow({ course, expanded, selectedLesson, sameCourse, inflight, mapBusy, compact, onRemoveCourse, onCourseMap, onToggle, onSelect, onHarvestLessons, onToggleMine }: CourseRowProps): JSX.Element {
  const sub = courseSubLine(course)
  // C6: only never-processed courses are deletable (cascade protection).
  const deletable = course.lessons.length === 0 && course.noteCount === 0 && onRemoveCourse != null
  const [pendingDelete, setPendingDelete] = useState(false)
  // 批6 (H21): 星标在途态——连点此前会发两次 school.setMine（收藏状态未定时按钮
  // 必须置灰）。ref 守同 tick 连点，state 只管视觉；onToggleMine 返回 Promise，
  // 落定（成功或失败）即解除禁用。
  const [pinBusy, setPinBusy] = useState(false)
  const pinBusyRef = useRef(false)
  const onPin = (): void => {
    if (pinBusyRef.current) return
    pinBusyRef.current = true
    setPinBusy(true)
    void (async () => {
      try {
        await onToggleMine(course.id, course.isMine !== true)
      } finally {
        pinBusyRef.current = false
        setPinBusy(false)
      }
    })()
  }
  return (
    // 批6 (P12/P14): data-course-id 是侧栏滚动定位的锚点——harvest 往返恢复把
    // 焦点课滚进可视区时按它找行（「我的学习」与「全部课程」两处 CourseTree
    // 的 class 相同，只有这个属性能唯一定位到课）。纯属性、无样式变化。
    <div class="item course-item" data-course-id={course.id} style={`--course-ink:${subjectInkVar(course.id)}`}>
      <div class="course-row-head">
        <button class="course-head" onClick={() => onToggle(course.id)} aria-expanded={expanded} title={course.name}>
          <span class="caret">{expanded ? <ChevronDown size={12} strokeWidth={1.75} /> : <ChevronRight size={12} strokeWidth={1.75} />}</span>
          {/* 批4 (P4): 紧凑行不渲染字徽——它与左侧学科色条、课名首字三者重复，
              省下的 28px 全给课名（名全显优先）。 */}
          {!compact && (
            <span class="course-mono" aria-hidden="true">
              {courseAvatarChar(course.name)}
            </span>
          )}
          <span class="course-name">{course.name}</span>
          {course.source === 'bilibili' && <span class="badge bili">B站</span>}
          {sameCourse && <span class="badge same">同课</span>}
          {course.lessons.length > 0 && <span class="course-count">{course.lessons.length}</span>}
        </button>
        {/* 批6 (T40): 三键顺序与全屏浏览页统一为「星标 → 导图 → 删除」——收藏最常用
            在前，破坏性动作最后（远离其余两键）；此前两处顺序互为镜像。 */}
        <button
          class={`pin-btn${course.isMine === true ? ' pinned' : ''}`}
          title={course.isMine === true ? '取消收藏标记' : '收藏这门课（排序置顶）'}
          aria-label={course.isMine === true ? `取消收藏 ${course.name}` : `收藏课程 ${course.name}`}
          aria-pressed={course.isMine === true}
          disabled={pinBusy}
          onClick={onPin}
        >
          <Star size={14} strokeWidth={1.75} fill={course.isMine === true ? 'currentColor' : 'none'} />
        </button>
        {onCourseMap != null && (
          <button
            class="pin-btn"
            title={mapBusy ? '正在聚合课程导图…' : `查看「${course.name}」的课程导图`}
            aria-label={`查看课程导图 ${course.name}`}
            disabled={mapBusy}
            onClick={() => onCourseMap(course.id)}
          >
            <GitBranch size={13} strokeWidth={1.75} />
          </button>
        )}
        {deletable && (
          <button class="pin-btn" title="删除这门课（未产生过笔记/任务）" aria-label={`删除课程 ${course.name}`} onClick={() => setPendingDelete(true)}>
            <Trash2 size={13} strokeWidth={1.75} />
          </button>
        )}
      </div>
      <Dialog
        open={pendingDelete}
        title={`删除课程「${course.name}」？`}
        message="只删除这条从未使用过的课程记录；一旦产生过笔记或任务，应用会拒绝删除以保护数据。"
        confirmLabel="删除"
        danger
        onConfirm={() => {
          setPendingDelete(false)
          onRemoveCourse?.(course.id)
        }}
        onCancel={() => setPendingDelete(false)}
      />
      {/* 批4 (P4): 副行让位——紧凑行收起时不渲染副行（教师·时间·教室），展开才
          出现；默认行（全部课程）保持常显副行。两档密度由此区分。 */}
      {sub != null && (!compact || expanded) && <div class="course-sub">{sub}</div>}
      {expanded &&
        (course.lessons.length === 0 ? (
          <div class="lesson-row empty">
            {/* 批6 (H21): 抓取按钮回到 disabled 形态——此前整颗按钮在在途时直接
                卸载（AGENTS 禁用的第三种 busy 形态：控件消失，用户看不到"正在做
                什么"也无法理解为什么按钮不见了）。in-flight 守卫由 App 侧
                harvestInflight 提供（play-harvest 的既有机制），这里只做视觉。 */}
            {inflight ? '正在抓取课时目录…' : '还没有课时目录'}
            <button class="btn small" onClick={() => onHarvestLessons(course.id)} disabled={inflight}>
              {inflight ? '抓取中…' : '抓取课时目录'}
            </button>
          </div>
        ) : (
          course.lessons.map((lesson) => (
            <button
              key={lesson.id}
              class={`lesson-row${lesson.id === selectedLesson ? ' selected' : ''}`}
              title={lesson.title}
              onClick={() => onSelect(lesson.id)}
            >
              <span class="lesson-title">{lesson.title}</span>
              <LessonBadge hasNote={lesson.hasNote} compact={compact} />
            </button>
          ))
        ))}
    </div>
  )
}
