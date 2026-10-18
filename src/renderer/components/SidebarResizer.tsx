import type { JSX } from 'preact'
import { useColumnResize } from '../hooks/use-column-resize'

/**
 * 批3 (plan 2026-10-18-ux-audit-remediation, P1/P5)：侧栏拖拽分隔条。
 * 4px 命中区 absolute 贴在 .sidebar 右缘（style.css，不占布局——内容盒宽
 * 一像素不变）；collapsed 态由 App 条件卸载（隐藏且禁拖）。双击复位默认宽度。
 */
export function SidebarResizer({ width, onWidthChange }: { width: number; onWidthChange: (next: number) => void }): JSX.Element {
  const { dragging, onPointerDown, onDoubleClick } = useColumnResize(width, onWidthChange)
  return (
    <div
      class={`sidebar-resizer${dragging ? ' dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="调整侧栏宽度"
      title="拖动调整侧栏宽度 · 双击复位"
      onPointerDown={onPointerDown}
      onDblClick={onDoubleClick}
    />
  )
}
