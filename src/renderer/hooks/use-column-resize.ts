import { useCallback, useState } from 'preact/hooks'
import type { JSX } from 'preact'

/**
 * 批3 (plan 2026-10-18-ux-audit-remediation, P1/P3/P5)：侧栏宽度参数化——
 * 304/48 收敛为 style.css 的 CSS 变量（单一事实源），本 hook 管「拖拽」这一维。
 *
 * pointer 事件全程用 clientX（CSS px）——window-zoom 对整个渲染层等比缩放，
 * 分隔条命中区与坐标同步放大，无需物理/DIP 换算（P3 已论证，与
 * `src/main/window-zoom.ts` 无耦合）。
 *
 * 宽度夹在 [240, min(480, 视口 40%)]：主窗 minWidth 960（index.ts:129）下
 * 上界恒 ≥384，与下限相容；窄窗（≤1024）侧栏挂载时即自动收起（App.tsx），
 * 宽度只在展开态有意义。
 */

export const SIDEBAR_WIDTH_DEFAULT = 304
export const SIDEBAR_WIDTH_MIN = 240
export const SIDEBAR_WIDTH_MAX = 480

/** 上界随视口比例走：min(480, 视口 40%)；视口再窄也不低于下限。 */
export function sidebarWidthBounds(viewportWidth: number): { min: number; max: number } {
  return {
    min: SIDEBAR_WIDTH_MIN,
    max: Math.max(SIDEBAR_WIDTH_MIN, Math.min(SIDEBAR_WIDTH_MAX, Math.round(viewportWidth * 0.4)))
  }
}

/** 把任意宽度收进当前视口允许的区间（恢复持久化值时同样过这道钳）。 */
export function clampSidebarWidth(width: number, viewportWidth: number): number {
  const { min, max } = sidebarWidthBounds(viewportWidth)
  return Math.min(max, Math.max(min, Math.round(width)))
}

/** <30 行的 pointer helper：onPointerDown 起拖（clientX 增量），onDoubleClick 复位。
 *  move/up 监听在 pointerdown 里同步挂、pointerup 里同步摘——不经过 effect，
 *  「按下立刻移动」不会丢事件；dragging 只驱动把手的视觉态。 */
export function useColumnResize(width: number, onChange: (next: number) => void): {
  dragging: boolean
  onPointerDown: (event: JSX.TargetedPointerEvent<HTMLElement>) => void
  onDoubleClick: () => void
} {
  const [dragging, setDragging] = useState(false)
  const onPointerDown = useCallback(
    (event: JSX.TargetedPointerEvent<HTMLElement>): void => {
      const startX = event.clientX
      const move = (e: PointerEvent): void => {
        onChange(clampSidebarWidth(width + (e.clientX - startX), window.innerWidth))
      }
      const end = (): void => {
        document.body.style.userSelect = ''
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        setDragging(false)
      }
      // 拖拽中禁选中：否则指针划过课程树会把文本选择一起带走。
      document.body.style.userSelect = 'none'
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
      setDragging(true)
    },
    [width, onChange]
  )
  return {
    dragging,
    onPointerDown,
    onDoubleClick: (): void => onChange(clampSidebarWidth(SIDEBAR_WIDTH_DEFAULT, window.innerWidth))
  }
}
