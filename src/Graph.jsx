import { useId, useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { parseFunction } from './expression'
import { useDark } from './theme'

const width = 320,
  height = 264
const lightColors = ['#315cf5', '#c3435a', '#098368', '#9952bc', '#ad6826']
const darkColors = ['#89a6ff', '#ff828d', '#5edab1', '#ca9cff', '#ffbe70']
const dashes = [undefined, '8 4', '2 3', '9 3 2 3', '4 4', '13 5', '8 3 2 3 2 3', '6 3 3 3', '14 3 4 3', '2 6']
const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
const fmt = (value) => (Number.isFinite(value) ? String(Number(value.toPrecision(6))) : '—')

export const defaultRange = { x: [-6, 6], y: [-5, 5] }

export function domain(range, fallback) {
  if (!Array.isArray(range) || range.length !== 2) return fallback
  const [low, high] = range
  return range.every((v) => Number.isFinite(v) && Math.abs(v) < 1e9) && high - low >= 1e-5 ? range : fallback
}

function gridStep([low, high], size) {
  const target = ((high - low) * 22) / size
  const unit = 10 ** Math.floor(Math.log10(target))
  return [1, 2, 5, 10].map((x) => x * unit).find((x) => x >= target * 0.84)
}

function ticks([low, high], size) {
  const step = gridStep([low, high], size)
  const values = []
  for (let n = Math.ceil(low / step); n < high / step; n++) {
    if (n !== 0) values.push({ value: n * step, labeled: n % 2 === 0 })
  }
  return values
}

function trace(fn, range, toY) {
  let path = ''
  let previous = NaN
  const dx = (range[1] - range[0]) / width
  for (let i = 0; i <= width; i += 0.5) {
    const y = toY(fn(range[0] + i * dx))
    if (Number.isFinite(y)) {
      const connect = Number.isFinite(previous) && Math.abs(previous - y) < height
      path += (connect ? 'L' : 'M') + i + ',' + clamp(y, -height, 2 * height).toFixed(2)
    }
    previous = y
  }
  return path
}

const shift = (axis, delta) => domain(axis.map((n) => n + delta * (axis[1] - axis[0])), axis)

function CurveLabel({ curve }) {
  return (
    <>
      <svg width="32" height="8" aria-hidden="true">
        <path d="M0 4h32" stroke={curve.color} strokeWidth="2.5" strokeDasharray={curve.dash} />
      </svg>
      曲线 {curve.number}
    </>
  )
}

export function Graph({ block, value, onChange, readOnly }) {
  const dark = useDark()
  const colors = dark ? darkColors : lightColors
  const [local, setLocal] = useState(null)
  const [hover, setHover] = useState(null)
  const [entry, setEntry] = useState('')
  const inputId = useId()
  const drag = useRef(null)
  const initial = { x: domain(block.x, defaultRange.x), y: domain(block.y, defaultRange.y) }
  const interactive = block.interactive === true && !readOnly
  const view = interactive ? (local ?? value) : block.interactive === true ? value : initial
  const x = domain(view?.x, initial.x),
    y = domain(view?.y, initial.y)
  const target = hover ?? (entry.trim() ? Number(entry) : null)
  const invalid = target !== null && (!Number.isFinite(target) || target < x[0] || target > x[1])
  const cursor = invalid ? null : target
  const toX = (n) => ((n - x[0]) * width) / (x[1] - x[0])
  const toY = (n) => ((y[1] - n) * height) / (y[1] - y[0])
  const ox = toX(0),
    oy = toY(0)
  const hasX = oy >= 0 && oy <= height,
    hasY = ox >= 0 && ox <= width
  const curves = useMemo(() => {
    const list = block.expressions ?? (block.expression ? [block.expression] : [])
    if (!Array.isArray(list)) return [{ error: '函数列表格式无效' }]
    return list.slice(0, 10).map((expr, i) => {
      try {
        return { fn: parseFunction(expr), number: i + 1, dash: dashes[i], color: colors[i % colors.length] }
      } catch (err) {
        return { error: err.message }
      }
    })
  }, [block.expressions, block.expression, colors])
  const plots = useMemo(
    () => curves.filter((c) => c.fn).map((c) => ({ ...c, d: trace(c.fn, x, toY) })),
    [curves, x[0], x[1], y[0], y[1]]
  )
  const points = Array.isArray(block.points)
    ? block.points.slice(0, 200).filter((p) =>
      Number.isFinite(p?.x) && Number.isFinite(p?.y) && p.x >= x[0] && p.x <= x[1] && p.y >= y[0] && p.y <= y[1]
    )
    : []
  const description = [
    (typeof block.alt === 'string' && block.alt.trim().replace(/。+$/, '')) || '平面直角坐标系',
    `x 从 ${fmt(x[0])} 到 ${fmt(x[1])}，y 从 ${fmt(y[0])} 到 ${fmt(y[1])}`,
    plots.length && `${plots.length} 条曲线`,
    // Exact coordinates and expressions can be the answer. Only read the labels drawn on the plot.
    points.length && `${points.length} 个标注点 ` + points
      .map((p) => p.label)
      .filter((label) => typeof label === 'string' && label.trim())
      .join('、'),
  ].filter(Boolean).join('。')

  // Flip a label to the other side of the y axis if a curve crosses it.
  function tickOnRight(tick) {
    const span = 8 * fmt(tick.value).length + 6
    if (ox < span) return true
    if (ox > width - span) return false
    const perPixel = (x[1] - x[0]) / width
    return plots.some(({ fn }) => {
      const a = toY(fn(-span * perPixel)),
        b = toY(fn(-5 * perPixel))
      const v = toY(tick.value)
      return v >= Math.min(a, b) - 6 && v <= Math.max(a, b) + 6
    })
  }

  function commit(next) {
    setHover(null)
    setEntry('')
    if (onChange) {
      onChange(next)
      setLocal(null)
    } else setLocal(next)
  }

  function zoom(factor) {
    const scale = (range) => {
      const center = (range[0] + range[1]) / 2
      return domain(
        range.map((v) => center + (v - center) * factor),
        range
      )
    }
    commit({ x: scale(x), y: scale(y) })
  }

  function adjust(e) {
    if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'Enter') e.preventDefault()
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const step = gridStep(x, width) / 10
    const direction = e.key === 'ArrowUp' ? 1 : -1
    const next = cursor === null ? (x[0] + x[1]) / 2 : cursor + direction * step
    setEntry(String(clamp(Number(next.toPrecision(15)), ...x)))
  }

  function move(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const origin = drag.current
    if (origin) {
      if (origin.id !== e.pointerId) return
      setLocal({
        x: shift(origin.x, (origin.left - e.clientX) / rect.width),
        y: shift(origin.y, (e.clientY - origin.top) / rect.height),
      })
      setHover(null)
      setEntry('')
    } else if (plots.length && document.activeElement?.id !== inputId) {
      setHover(clamp(x[0] + ((x[1] - x[0]) * (e.clientX - rect.left)) / rect.width, ...x))
    }
  }

  const handlers = interactive
    ? {
        tabIndex: 0,
        'aria-description': '用方向键平移视图',
        onKeyDown(e) {
          if (e.altKey || e.metaKey || e.ctrlKey || !e.key.startsWith('Arrow')) return
          e.preventDefault()
          const horizontal = e.key === 'ArrowRight' || e.key === 'ArrowLeft'
          const delta = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.1 : -0.1
          commit(horizontal ? { x: shift(x, delta), y } : { x, y: shift(y, delta) })
        },
        onPointerDown(e) {
          if (drag.current || e.button !== 0) return
          if (document.activeElement?.id === inputId) document.activeElement.blur()
          move(e)
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, left: e.clientX, top: e.clientY, x, y }
        },
        onPointerMove: move,
        onPointerLeave(e) {
          if (e.pointerType === 'mouse') setHover(null)
        },
        onLostPointerCapture(e) {
          if (drag.current?.id !== e.pointerId) return
          drag.current = null
          if (local) commit(local)
        },
      }
    : {}

  return (
    <figure className="rich-graph" aria-label="函数图像">
      <svg
        viewBox="0 0 320 264"
        className={interactive ? 'graph-interactive' : undefined}
        role="img"
        aria-label={description}
        {...handlers}
      >
        <style>{`
        .graph-grid { stroke: ${dark ? '#373a42' : '#e7ebf2'}; stroke-width: .85; }
        .graph-axis { stroke: currentColor; stroke-width: 1.35; }
        .graph-symbol, .graph-tick { paint-order: stroke; stroke: ${dark ? '#202226' : '#fff'}; stroke-width: 3px; stroke-linejoin: round; }
        .graph-symbol { font: italic 16px KaTeX_Math, serif; }
        .graph-tick { font: 12px KaTeX_Main, serif; }
      `}</style>
        {ticks(x, width).map((t) => {
          const u = toX(t.value)
          return (
            <g key={t.value}>
              <path className="graph-grid" d={'M' + u + ' 0v264'} />
              {hasX && <path className="graph-axis" d={'M' + u + ',' + oy + 'v-3'} />}
              {t.labeled && u > 12 && u < width - 18 && (
                <text className="graph-tick" textAnchor="middle" x={u} y={clamp(oy + 15, 15, height - 4)}>
                  {fmt(t.value)}
                </text>
              )}
            </g>
          )
        })}
        {ticks(y, height).map((t) => {
          const v = toY(t.value)
          const right = t.labeled && tickOnRight(t)
          return (
            <g key={t.value}>
              <path className="graph-grid" d={'M0 ' + v + 'h320'} />
              {hasY && <path className="graph-axis" d={'M' + ox + ',' + v + 'h3'} />}
              {t.labeled && v > 16 && v < height - 8 && (
                <text
                  className="graph-tick"
                  textAnchor={right ? 'start' : 'end'}
                  y={v + 4}
                  x={clamp(ox + (right ? 6 : -6), 6, width - 6)}
                >
                  {fmt(t.value)}
                </text>
              )}
            </g>
          )
        })}
        {hasX && (
          <g transform={'translate(0,' + oy + ')'}>
            <path d="M0 0H316" className="graph-axis" />
            <path d="M308 -4L318 0L308 4Z" />
            <text className="graph-symbol" x="304" y="-9">
              x
            </text>
          </g>
        )}
        {hasY && (
          <g transform={'translate(' + ox + ',0)'}>
            <path d="M0 5V264" className="graph-axis" />
            <path d="M-4 12L0 2L4 12Z" />
            <text className="graph-symbol" x="8" y="15">
              y
            </text>
          </g>
        )}
        {hasX && hasY && (
          <text className="graph-symbol" x={ox - 16} y={oy + 16}>
            O
          </text>
        )}
        {plots.map((c, i) => (
          <path key={i} fill="none" stroke={c.color} strokeWidth="2.5" strokeDasharray={c.dash} strokeLinejoin="round" d={c.d} />
        ))}
        {points.map((p, i) => {
          const u = toX(p.x),
            v = toY(p.y)
          return (
            <g key={i}>
              <circle cx={u} cy={v} r="3.6" />
              <text className="graph-symbol" x={u + (p.x < 0 ? -19 : 8)} y={v - 7}>
                {typeof p.label === 'string' ? p.label : ''}
              </text>
            </g>
          )
        })}
        {interactive && cursor != null && (
          <g data-snapshot-ignore="">
            <path d={'M' + toX(cursor) + ' 0v264'} stroke="#8490a4" strokeDasharray="3" />
            {plots.map((c, i) => {
              const v = toY(c.fn(cursor))
              return v >= 0 && v <= height && <circle key={i} fill={c.color} cx={toX(cursor)} cy={v} r="4" />
            })}
          </g>
        )}
      </svg>
      {interactive && <span className="graph-pan-hint" aria-hidden="true" data-snapshot-ignore="">方向键平移</span>}
      {curves
        .filter((c) => c.error)
        .map((c, i) => (
          <small key={i}>无法绘制曲线 · {c.error}</small>
        ))}
      {interactive && (
        <div className="graph-readout" data-ink-target="">
          <div className="graph-tools">
            <button type="button" title="缩小图像" onClick={() => zoom(1.5)}>
              <Minus size={15} />
            </button>
            <button type="button" title="放大图像" onClick={() => zoom(2 / 3)}>
              <Plus size={15} />
            </button>
            <button type="button" title="复原图像" onClick={() => commit(initial)}>
              <RotateCcw size={14} />
            </button>
          </div>
          {plots.length > 0 && (
            <>
              <label>
                x =
                <input
                  id={inputId}
                  aria-label="横坐标 x"
                  aria-invalid={invalid}
                  title="输入横坐标，用上下键微调"
                  placeholder="输入 x"
                  value={hover == null ? entry : fmt(hover)}
                  onFocus={() => setHover(null)}
                  onChange={(e) => setEntry(e.target.value)}
                  onKeyDown={adjust}
                />
              </label>
              <output htmlFor={inputId} aria-live={hover == null ? 'polite' : 'off'} aria-atomic="true">
                {invalid ? `请输入 ${fmt(x[0])} 至 ${fmt(x[1])} 之间的数` : plots.map((curve) => {
                  const result = cursor == null ? null : curve.fn(cursor)
                  return (
                    <span key={curve.number}>
                      {plots.length > 1 && <CurveLabel curve={curve} />}
                      {' y = '}{result == null ? '—' : Number.isFinite(result) ? fmt(result) : '无定义'}
                    </span>
                  )
                })}
              </output>
            </>
          )}
        </div>
      )}
      {!interactive && plots.length > 1 && (
        <figcaption className="graph-legend">
          {plots.map((curve) => <span key={curve.number}><CurveLabel curve={curve} /></span>)}
        </figcaption>
      )}
    </figure>
  )
}
