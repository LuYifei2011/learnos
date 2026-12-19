import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { strokeBounds } from './draftViewport'
import { useDark } from './theme'
import { Redox } from './Redox'
import { Rich } from './Rich'
import { buffer, drawStroke, pageBounds } from './inkHistory'
import { layoutBoard, expandBridges } from './teacherLayout'
import './teacherBoard.css'

// An integral alpha mask makes every "would this cover handwriting?" test
// constant time, including where part of a stroke has been erased.
function handwriting(strokes, fit, width, origin, dark) {
  if (!strokes.length) return { occupied: () => false, top: 0, bottom: 0 }
  const bounds = pageBounds(strokes, strokes[0].page)
  const height = (bounds.top + bounds.height - origin.top) * fit
  const scale = Math.min(1, 1536 / Math.max(width, height))
  const canvas = buffer(Math.ceil(width * scale), Math.ceil(height * scale))
  const ctx = canvas.getContext('2d')
  const boxes = []
  for (const stroke of strokes) {
    drawStroke(ctx, stroke, fit * scale, dark, Infinity, undefined, origin)
    if (stroke.tool === 'eraser') continue
    const { left, top, right, bottom } = strokeBounds(stroke)
    boxes.push([
      (left - origin.left) * fit,
      (top - origin.top) * fit,
      (right - origin.left) * fit,
      (bottom - origin.top) * fit,
    ])
  }
  const w = canvas.width,
    h = canvas.height
  const { data } = ctx.getImageData(0, 0, w, h)
  const sums = new Int32Array((w + 1) * (h + 1))
  let top = h,
    bottom = 0
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 3) row++
      const i = (y + 1) * (w + 1) + x + 1
      sums[i] = sums[i - w - 1] + row
    }
    if (row) {
      top = Math.min(top, y)
      bottom = y + 1
    }
  }
  const at = (x, y) => sums[Math.max(0, Math.min(h, y)) * (w + 1) + Math.max(0, Math.min(w, x))]
  return {
    canvas,
    scale,
    boxes,
    ranges: boxes.map((box) => [box[1], box[3]]),
    top: bottom ? top / scale : 0,
    bottom: bottom / scale,
    occupied([left, top, right, bottom]) {
      const x = Math.floor(left * scale),
        y = Math.floor(top * scale)
      const u = Math.ceil(right * scale),
        v = Math.ceil(bottom * scale)
      return at(u, v) + at(x, y) > at(x, v) + at(u, y)
    },
  }
}

// Older lessons may only contain “+2” or an unlabeled arrow. Keep both
// endpoints legible in the separate explanation even without model text.
function Excerpt({ ink, box, width, path, visible }) {
  const ref = useRef()
  const [x, y, r, b] = box
  const scale = Math.min(width / (r - x), 340 / (b - y), 1.5)
  const w = Math.ceil((r - x) * scale),
    h = Math.ceil((b - y) * scale)
  useLayoutEffect(() => {
    if (!ink.canvas || !visible) return
    const ctx = ref.current.getContext('2d')
    ctx.clearRect(0, 0, w * 2, h * 2)
    ctx.drawImage(
      ink.canvas,
      x * ink.scale,
      y * ink.scale,
      (r - x) * ink.scale,
      (b - y) * ink.scale,
      0,
      0,
      w * 2,
      h * 2
    )
  }, [ink, x, y, r, b, w, h, visible])
  return (
    <div className="teacher-copy" style={{ width: w, height: h }}>
      {visible && <canvas ref={ref} width={w * 2} height={h * 2} style={{ width: w, height: h }} aria-label="原稿片段" />}
      {path && (
        <Marks item={{
          box: [0, 0, w, h],
          lines: [{ ...path, points: path.points.map(([u, v]) => [u * w, v * h]) }],
        }} />
      )}
    </div>
  )
}

function Redraw({ ink, item, width }) {
  const { entry, a, b, detached } = item
  if (entry.reaction) return <Redox reaction={entry.reaction} />
  const block = entry.redraw ?? entry.block
  const copy = !block && (b || entry.type === 'path' || !entry.standalone)
  const space = Math.max(1, b ? (width - 78) / 2 : width - 44)
  return (
    <>
      {copy && (
        <div className="teacher-pair">
          <Excerpt ink={ink} box={a} width={space} visible={detached} path={entry.type === 'path' && entry} />
          {b && (
            <>
              <ArrowRight size={18} aria-label="指向" />
              <Excerpt ink={ink} box={b} width={space} visible={detached} />
            </>
          )}
        </div>
      )}
      <Rich text={entry.standalone ?? entry.text} blocks={block ? [block] : undefined} />
    </>
  )
}

function Marks({ item }) {
  const { box, circle, lines } = item
  if (!circle && !lines?.length) return null
  return (
    <svg width="1" height="1" aria-hidden="true">
      <g transform={`translate(${-box[0]} ${-box[1]})`}>
        {circle && (
          <ellipse
            cx={(circle[0] + circle[2]) / 2}
            cy={(circle[1] + circle[3]) / 2}
            rx={(circle[2] - circle[0]) / 2}
            ry={(circle[3] - circle[1]) / 2}
          />
        )}
        {lines?.map(({ points, arrow, thin, dashed }, j) => {
          const [x, y] = points.at(-1)
          const [u, v] = points.at(-2)
          const angle = (Math.atan2(y - v, x - u) * 180) / Math.PI
          return (
            <g key={j} strokeWidth={thin ? 1.2 : 1.8}>
              <polyline points={points.join(' ')} strokeDasharray={dashed ? '5 4' : undefined} />
              {arrow && (
                <path
                  d="M -6 -3.5 L 0 0 L -6 3.5"
                  transform={`translate(${x} ${y}) rotate(${angle}) scale(${Math.min(1, Math.hypot(x - u, y - v) / 9)})`}
                />
              )}
            </g>
          )
        })}
      </g>
    </svg>
  )
}

export function TeacherBoard({ entries: steps, strokes, fit, width, left, top: paperTop, onBounds }) {
  const entries = useMemo(() => expandBridges(steps), [steps])
  const root = useRef()
  const [sizes, setSizes] = useState([])
  const dark = useDark()
  const ink = useMemo(
    () => handwriting(strokes, fit, width, { left, top: paperTop }, dark),
    [strokes, fit, width, left, paperTop, dark]
  )
  const { items, top, bottom, gaps, extra, localWidths } = useMemo(
    () => layoutBoard(entries, sizes, fit, width, ink, left, paperTop),
    [entries, sizes, fit, width, ink, left, paperTop]
  )

  // Measure the rendered math and diagrams, including late font/image loads.
  useLayoutEffect(() => {
    const nodes = [...root.current.children].map((el) => [
      el.querySelector('.teacher-text'),
      el.querySelector('.teacher-separate'),
      el.querySelector('.teacher-local'),
    ])
    function measure() {
      const next = nodes.map(([inline, separate, local]) => {
        const size = (el) => [el?.offsetWidth || 0, el?.offsetHeight || 0]
        const overflows = (el) => el && [el, ...el.querySelectorAll('.katex-display')]
          .some((n) => n.scrollWidth > n.clientWidth + 1)
        // A horizontally scrolling formula hasn't actually fit beside the ink.
        const normal = separate && overflows(inline) ? [width + 1, inline.offsetHeight] : size(inline)
        return [...normal, ...size(separate), ...(overflows(local) ? [0, 0] : size(local))]
      })
      setSizes((prev) =>
        next.length === prev.length && next.every((size, i) => size.every((v, j) => prev[i][j] === v))
          ? prev
          : next
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const node of nodes.flat()) if (node) observer.observe(node)
    return () => observer.disconnect()
  }, [entries, width, localWidths.join()])
  useLayoutEffect(() => {
    onBounds({ top, bottom, gaps, extra })
  }, [top, bottom, gaps, extra, onBounds])

  return (
    <div className="teacher-board" aria-label="AI 板书" ref={root} style={{ '--teacher-width': width + 'px' }}>
      {entries.map((e, i) => {
        const item = items[i]
        const [x, y, right, bottom] = item.box
        const separate = e.type === 'connect' || !!(e.anchor && (e.redraw || (e.block ? e.standalone : e.text)))
        const compact = item.compact && !item.detached
        const body = <Rich text={e.text} blocks={e.block ? [e.block] : undefined} />
        const position = item.text ? { left: item.text[0] - x, top: item.text[1] - y } : {}
        return (
          <div
            className="teacher-item"
            data-role={e.role}
            data-tone={e.tone}
            data-type={e.reaction ? 'redox' : e.type}
            data-source={e.source}
            data-teacher-index={i}
            key={i}
            style={{ left: x, top: y, width: right - x, height: bottom - y }}
          >
            <Marks item={item} />
            {(e.text || e.block) && (
              <div
                className="teacher-text"
                style={position}
                data-measure={compact || (item.detached && separate) || undefined}
              >
                {body}
              </div>
            )}
            {localWidths[i] && (
              <div
                className="teacher-text teacher-local"
                style={{ ...position, maxWidth: localWidths[i] }}
                data-measure={!compact || undefined}
              >
                {body}
              </div>
            )}
            {separate && (!e.reaction || e.side === 'above') && (
              <div className="teacher-separate" style={position} data-measure={!item.detached || undefined}>
                <Redraw ink={ink} item={item} width={width} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
