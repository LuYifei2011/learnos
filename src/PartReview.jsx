import { slotLabel } from '../shared/answerSlots'
import { useLayoutEffect, useRef } from 'react'
import { strokeBounds } from './draftViewport'
import { Rich } from './Rich'

export function stepScore(rows) {
  const full = rows.reduce((n, s) => n + s.marks, 0)
  if (rows.some(s => s.earned == null)) return '得分待核实 · 满分 ' + full
  return rows.reduce((n, s) => n + s.earned, 0) + ' / ' + full + ' 分'
}

export function partNotes(rubric, steps, slot) {
  return rubric.filter(s => (s.slot ?? s.part) === slot).map((s, i) => {
    const row = { ...s, ...steps[s.id - 1] }
    const source = row.from && rubric[row.from - 1]
    const origin = source && (!source.part ? '第 ' + source.id + ' 空' : (source.slot ?? source.part) === slot ? '本问前步' : slotLabel(source))
    const deduction = row.earned == null ? '待核实' : source ? '沿用' + origin + '错值 · 不扣分' :
      row.status === 'blank' ? '未作答 · 0 分' : row.status === 'correct' ? '正确' : '扣 ' + (row.marks - row.earned) + ' 分'
    return { ...row, number: i + 1, deduction }
  })
}

export function PartNotes({ rows }) {
  return <div className="part-notes" data-snapshot-ignore="">
    {rows.map(row => (
      <div key={row.id} data-verdict={row.status}>
        <strong>{row.blank ? '第 ' + row.blank + ' 空' : '第 ' + row.number + ' 步'} · {row.topic && row.topic + ' · '}{row.deduction}</strong>
        <Rich text={row.evidence} />
      </div>
    ))}
  </div>
}

// The mark shares the canvas transform. Put the label in nearby whitespace
// only. The complete explanation always remains available below this pad.
export function PartMarks({ rows, strokes, width, height, fit }) {
  const root = useRef()
  const marks = rows.filter(row => row.box)
  useLayoutEffect(() => {
    const occupied = strokes.filter(s => s.tool !== 'eraser').map(stroke => {
      const { left, top, right, bottom } = strokeBounds(stroke)
      return [left, top, right, bottom].map(n => n * fit)
    })
    for (const [i, node] of [...root.current.children].entries()) {
      const [l, t, r, b] = marks[i].box.map(n => n * fit)
      const label = node.firstElementChild
      const w = label.offsetWidth, h = label.offsetHeight
      const center = Math.max(3, Math.min((l + r - w) / 2, width - w - 3))
      const mid = Math.max(3, Math.min((t + b - h) / 2, height - h - 3))
      const place = [[r + 9, mid], [center, b + 9], [center, t - h - 9], [l - w - 9, mid]]
        .find(([x, y]) => x >= 2 && y >= 2 && x + w <= width - 2 && y + h <= height - 2 &&
          occupied.every(([a, c, u, v]) => x > u + 4 || x + w < a - 4 || y > v + 4 || y + h < c - 4))
      label.style.visibility = place ? 'visible' : 'hidden'
      if (place) {
        const [x, y] = place
        occupied.push([x, y, x + w, y + h])
        label.style.left = (x - l + 2) + 'px'
        label.style.top = (y - t + 2) + 'px'
      }
    }
  }, [marks, strokes, width, height, fit])
  return <div ref={root} className="part-marks" data-snapshot-ignore="" aria-hidden="true">
    {marks.map(row => {
      const [l, t, r, b] = row.box.map(n => n * fit)
      return <div key={row.id} data-verdict={row.status}
        style={{ left: l - 4, top: t - 4, width: r - l + 8, height: b - t + 8 }}>
        <span>{row.blank ? '第 ' + row.blank + ' 空' : '第 ' + row.number + ' 步'} · {row.label && row.label + ' · '}{row.deduction}</span>
      </div>
    })}
  </div>
}
