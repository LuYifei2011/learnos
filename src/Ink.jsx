import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  DraftingCompass,
  Eraser,
  Focus,
  Highlighter,
  Hand,
  Minus,
  CirclePlay,
  MessageSquareText,
  MessagesSquare,
  Pause,
  Pen,
  Play,
  Plus,
  RectangleHorizontal,
  Redo2,
  Ruler,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { buffer, captureFinalPages, drawStroke, historyAt, inkColor, inkPalette, pageBounds } from './inkHistory'
import { useNativeInk, flushNativeInk } from './useNativeInk'
import { fitPage, homeView, minZoom, maxZoom, strokeBounds } from './draftViewport'
import { useDraftViewport } from './useDraftViewport'
import { collectSamples, fitCircle } from './pen'
import { questionZoom } from './questionZoom'
import { anchorStroke, questionPlacement } from './questionInk'
import { Annotations, Working } from './DraftReview'
import { DraftRegionButton } from './DraftRegion'
import { paintGaps } from './teacherLayout'
import { TeacherBoard } from './TeacherBoard'
import { boardTurns, boardEntries, boardStages } from '../shared/boardHistory'
import { resolveLegacyMarks } from './inkHistory'
import { useDark } from './theme'
import './ink.css'

const toolNames = {
  pen: '书写',
  marker: '荧光笔',
  eraser: '橡皮擦',
  undo: '撤销',
  redo: '重做',
  clear: '清空',
  page: '翻页',
}
const tools = { pen: Pen, marker: Highlighter, eraser: Eraser }
const shapes = {
  compass: { icon: DraftingCompass, label: '圆规', hint: '先取长，再绕圆心画弧' },
  circle: { icon: Circle, label: '整圆', hint: '从圆心拖到圆周' },
  line: { icon: Ruler, label: '线段', hint: '从起点拖到终点' },
  rectangle: { icon: RectangleHorizontal, label: '矩形', hint: '拖动对角线' },
}
const sizes = { pen: [1.5, 2.5, 4], marker: [10, 16, 22], eraser: [12, 24, 36] }
const maxPages = 8
const homeBounds = { left: 0, top: 0, width: 1, height: 1 }
// Automatic mode follows the input device for this visit. Preserve an
// explicit setting from the older "ignore touch" checkbox on all boards.
let penSeen = false
const touchMode = () => localStorage.getItem('ink/ignoreTouch') ?? 'auto'
function fingerMoves() {
  const mode = touchMode()
  return mode === 'auto' ? penSeen : mode === 'true'
}

function TouchMode({ draft }) {
  const [mode, setMode] = useState(touchMode)
  return (
    <>
      <label>
        单指操作
        <select value={mode} onChange={e => {
          const value = e.target.value
          if (value === 'auto') localStorage.removeItem('ink/ignoreTouch')
          else localStorage.setItem('ink/ignoreTouch', value)
          setMode(value)
        }}>
          <option value="auto">自动</option>
          <option value="true">{draft ? '平移' : '滚动'}</option>
          <option value="false">书写</option>
        </select>
      </label>
      <small className="ink-touch-tip">
        {mode === 'auto' && (draft ? '用笔后，单指平移。' : '用笔后，单指滚动题目。')}
        {draft ? '双指可平移或缩放。' : '双指可滚动题目。'}
      </small>
    </>
  )
}

function loadBrushes(layer) {
  const brushes = {
    pen: { size: 2.5, color: layer === 'question' ? '#e14347' : '#273149' },
    marker: { size: 16, color: '#ffc412' },
    eraser: { size: 24, color: '#8893a5' },
  }
  for (const tool of Object.keys(brushes)) {
    const key = 'ink/' + layer + '/' + tool
    const color = localStorage.getItem(key + '/color')
    const size = Number(localStorage.getItem(key + '/size'))
    if (Object.hasOwn(inkPalette, color)) brushes[tool].color = color
    if (sizes[tool].includes(size)) brushes[tool].size = size
  }
  return brushes
}

function Tool({ icon: Icon, label, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      <Icon size={17} strokeWidth={1.8} />
    </button>
  )
}

function Brushes({ tool, setTool, style, update, dark, compact, hand, draft, resetCompass }) {
  const [open, setOpen] = useState(false)
  const shape = !hand && shapes[tool]
  const anchor = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => {
      if (!anchor.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  return (
    <div
      className="ink-brushes"
      ref={anchor}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      {Object.entries(compact ? { pen: Pen, eraser: Eraser } : tools).map(([name, Icon]) => (
        <Tool
          key={name}
          icon={Icon}
          label={toolNames[name]}
          aria-pressed={!hand && tool === name}
          onClick={() => {
            setOpen(!hand && tool === name && open !== 'brush' && 'brush')
            setTool(name)
          }}
        />
      ))}
      {!compact && (
        <Tool
          icon={shape?.icon ?? DraftingCompass}
          label={shape ? '作图工具 · ' + shape.label : '作图工具'}
          aria-pressed={!!shape}
          aria-expanded={open === 'shape'}
          onClick={() => setOpen(open !== 'shape' && 'shape')}
        />
      )}
      <button
        type="button"
        title="笔触设置"
        aria-label="笔触设置"
        aria-expanded={open === 'brush'}
        onClick={() => setOpen(open !== 'brush' && 'brush')}
      >
        <span className="ink-dot" style={{ background: inkColor(style.color, dark) }} />
        <ChevronDown size={12} />
      </button>
      {open === 'shape' && (
        <div className="ink-palette ink-shapes">
          {resetCompass && (
            <button type="button" onClick={() => {
              resetCompass()
              setTool('compass')
              setOpen(false)
            }}>
              <DraftingCompass size={18} />
              重新取长
              <small>调整圆规开口</small>
            </button>
          )}
          {Object.entries(shapes).map(([name, { icon: Icon, label, hint }]) => (
            <button
              key={name}
              type="button"
              aria-pressed={tool === name && !hand}
              onClick={() => {
                setTool(name)
                setOpen(false)
              }}
            >
              <Icon size={18} />
              {label}
              <small>{name === 'compass' && resetCompass ? '沿用上次开口' : hint}</small>
            </button>
          ))}
        </div>
      )}
      {open === 'brush' && (
        <div className="ink-palette">
          {tool !== 'eraser' && (
            <div className="ink-swatches">
              {Object.entries(inkPalette).map(([color, { label }]) => (
                <button
                  type="button"
                  style={{ background: inkColor(color, dark) }}
                  key={color}
                  aria-label={dark && label === '墨黑' ? '白色' : label}
                  aria-pressed={style.color === color}
                  onClick={() => update({ color })}
                >
                  {style.color === color && <Check size={15} />}
                </button>
              ))}
            </div>
          )}
          <div className="ink-sizes">
            {sizes[shapes[tool] ? 'pen' : tool].map((size, i) => (
              <button type="button" aria-pressed={style.size === size} key={size} onClick={() => update({ size })}>
                <i style={{ height: 2 + i * 3 }} />
                {['细', '中', '粗'][i]}
              </button>
            ))}
          </div>
          <TouchMode draft={draft} />
        </div>
      )}
    </div>
  )
}

function CompassGuide({ compass, origin, fit }) {
  const { x, y, radius, angle } = compass ?? {}
  const r = radius * fit
  const dx = r * Math.cos(angle), dy = r * Math.sin(angle)
  const lift = Math.min(64, r * 0.65)
  const hx = dx / 2 + lift * Math.sin(angle), hy = dy / 2 - lift * Math.cos(angle)
  return (
    <div className="ink-compass" data-snapshot-ignore="">
      {compass && (
        <svg width="100%" height="100%" aria-hidden="true">
          <g transform={`translate(${(x - origin.left) * fit} ${(y - origin.top) * fit})`} fill="none" stroke="currentColor">
            <circle r={r} strokeDasharray="4 5" opacity=".5" />
            <path d={`M0 0 L${hx} ${hy} L${dx} ${dy}`} strokeWidth="3" strokeLinejoin="round" opacity=".65" />
            <circle cx={hx} cy={hy} r="5" strokeWidth="2" fill="var(--surface)" />
            <circle r="6" strokeWidth="1.5" />
            <path d="M-10 0H10 M0 -10V10" />
            <circle cx={dx} cy={dy} r="4" fill="currentColor" stroke="var(--surface)" />
          </g>
        </svg>
      )}
      <small>{compass ? '点按换圆心 · 绕针画弧 · 菜单可重新取长' : '从一点拖到另一点，量取圆规开口'}</small>
    </div>
  )
}

function useDimensions(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = ref.current
    const refresh = () => {
      setSize({ width: node.clientWidth, height: node.clientHeight })
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(node)
    // A diagram or option can move even when the whole question still fits
    // inside the panel. Watch the content, including horizontally scrolled math.
    for (const part of node.querySelectorAll('.question-body > *, .option, .illustration, img, .blank-field')) {
      observer.observe(part)
    }
    document.fonts.addEventListener('loadingdone', refresh)
    node.addEventListener('scroll', refresh, true)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', refresh)
      node.removeEventListener('scroll', refresh, true)
    }
  }, [ref])
  return size
}

export function Ink({
  children,
  layer,
  sketch,
  blank,
  events,
  onEvent,
  native,
  active,
  readOnly,
  toolbarSlot,
  annotations,
  result,
  chat,
  timeline,
  work,
  onAsk,
  onAskRegion,
  onReplay,
  ref,
}) {
  const dark = useDark()
  const draft = layer === 'draft'
  const question = layer === 'question'
  const log = useMemo(
    () => events.filter((e) => e.layer === layer && (!blank || e.page === blank)),
    [events, layer, blank]
  )
  const [tool, setTool] = useState('pen')
  const [compass, setCompass] = useState(null)
  const [guide, setGuide] = useState(null)
  const brushTool = shapes[tool] ? 'pen' : tool
  const [styles, setStyles] = useState(() => loadBrushes(layer))
  const [reviewPage, setReviewPage] = useState(null)
  const [annotated, setAnnotated] = useState(true)
  const [selection, setSelection] = useState(null)
  const [stage, setStage] = useState(null)
  const [extents, setExtents] = useState(null)
  const [note, setNote] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [playing, setPlaying] = useState(false)
  const replay = cursor !== null
  const drawable = active && !readOnly && !replay && !selection
  const count = replay ? cursor : log.length
  const step = log[count - 1]
  const next = playing && log[count]
  const turns = useMemo(() => boardTurns(result, chat), [result, chat])
  const hasReview = draft && !!(turns.length || annotations?.length || work?.length)
  const firstMarked = turns.at(-1)?.board[0]?.page ?? annotations?.[0]?.page
  const page =
    blank ??
    next?.page ??
    ((readOnly || selection) && !replay ? (reviewPage ?? firstMarked) : null) ??
    step?.page ??
    1
  const showReview = hasReview && !replay && annotated && (readOnly || !!selection)
  useLayoutEffect(() => {
    setCompass(null)
    setGuide(null)
  }, [page, layer])
  const lesson = useMemo(() => {
    if (!showReview || selection?.legacy) return
    const latest = turns.findLast((t) => t.board.some((e) => e.page === page))
    const source =
      turns.find((t) => t.source === selection?.source && t.board.some((e) => e.page === page)) ?? latest
    if (!source) return
    const { count: saved } = source.board.find((e) => e.page === page)
    const ink = log.filter((e) => e.page === page && e.type !== 'page')
    // Opening an old reply restores just that revision for display. Editing,
    // replay and capture always use the unmodified, complete journal.
    if (saved > ink.length || (saved !== ink.length && !selection)) return
    // A follow-up may build on a grade that has since been superseded.
    // Recall that grade only when explicitly opening its conversation turn.
    const earlier = selection?.source && source.source !== 'grade' && source.at < result?.boardAt
    const prior = earlier && timeline?.findLast((entry) => entry.type === 'grade' && entry.at <= source.at)
    return {
      entries: boardEntries(prior ? boardTurns(prior.result, chat) : turns, page, saved, source.source),
      ink: ink.slice(0, saved),
      historical: saved !== ink.length || latest !== source,
    }
  }, [log, page, selection, showReview, turns, timeline, chat, result])
  const stages = useMemo(() => lesson && boardStages(lesson.entries), [lesson])
  const defaultStage = lesson?.entries.at(-1)?.source === 'grade' ? 'root' : 'full'
  const currentStage = stages?.length > 2
    ? stages.find((s) => s.id === (stage ?? defaultStage)) ?? stages.at(-1)
    : stages?.at(-1)
  const gaps = lesson && extents?.gaps
  const savedMarks = useMemo(() => {
    const currentPage = !lesson && annotations ? annotations.filter((a) => a.page === page) : []
    return currentPage.length ? resolveLegacyMarks(currentPage, log, page) : []
  }, [annotations, log, page, lesson])
  const reviewing = showReview && !!(lesson || work?.length || savedMarks.length)
  const pages = log.reduce((max, e) => Math.max(max, e.page), 1)
  const history = useMemo(
    () => (lesson ? historyAt(lesson.ink, page) : historyAt(log, page, count)),
    [log, page, count, lesson]
  )
  // A stable frame lets the whole replay share the same coordinates.
  const frameEvents = replay || !draft ? log : history.strokes
  const bounds = useMemo(() => question ? homeBounds : pageBounds(frameEvents, page), [question, frameEvents, page])
  const left = Math.min(bounds.left, ...savedMarks.map((m) => Math.min(m.x1 ?? bounds.left, m.x2 ?? bounds.left)))
  const paperTop = Math.min(bounds.top, ...savedMarks.map((m) => Math.min(m.y1 ?? bounds.top, m.y2 ?? bounds.top)))
  const marks = useMemo(
    () => savedMarks.map((m) => m.type === 'unplaced' ? m : {
      ...m,
      x1: m.x1 - left,
      x2: m.x2 - left,
      y1: m.y1 - paperTop,
      y2: m.y2 - paperTop,
    }),
    [savedMarks, left, paperTop]
  )
  const area = useRef(null)
  const board = useRef(null)
  const content = useRef(null)
  const cached = useRef(null)
  const rendered = useRef([])
  const renderedOrigin = useRef(homeView)
  const pixelScale = useRef(1)
  const renderedDark = useRef(dark)
  const current = useRef(null)
  const tipPath = useRef(null)
  const pan = useRef(null)
  const placement = useRef(null)
  const dimensions = useDimensions(area)
  const { width, height } = dimensions

  // Keep the same PencilKit canvas (and undo stack) when the user expands
  // the question tools. Only explicit drawing mode takes over the controls.
  const instantInk = question && window.learnOSInstantInk && !readOnly && !replay
  const inline = useNativeInk({
    native, enabled: drawable || instantInk || (draft && !readOnly && !selection && !replay),
    board, content, layer, page, log, strokes: history.strokes, dark, onEvent, dimensions, toolbarSlot,
  })
  const instant = instantInk && inline.active && !drawable
  const visibleStrokes = question && inline.backdrop ? inline.backdrop : history.strokes
  const navigable = draft && active && !reviewing && !selection && !replay && !inline.active
  const overview = useMemo(
    () => draft && history.strokes.some((s) => s.tool !== 'eraser') ? fitPage(bounds, width, height) : homeView,
    [draft, history.strokes, bounds, width, height]
  )
  const lastWritten = draft && !readOnly && history.strokes.at(-1)
  // Resume close enough to read the latest work even if two notes are miles apart.
  const initialView = lastWritten && !step?.native && lastWritten.paperX !== undefined && width
    ? { left: lastWritten.paperX, top: lastWritten.paperY, scale: Math.min(maxZoom, width / lastWritten.width) }
    : overview
  const viewport = useDraftViewport(board, navigable, page + '/' + !!readOnly, initialView, current)

  // Make room on the paper after the last written line. Trim only the
  // surrounding whitespace: the canvas and its overlay keep a common origin.
  const trim = useMemo(() => {
    if (!reviewing) return
    let top = Infinity,
      bottom = -Infinity
    for (const stroke of history.strokes) {
      if (stroke.tool === 'eraser') continue
      const box = strokeBounds(stroke)
      top = Math.min(top, box.top)
      bottom = Math.max(bottom, box.bottom)
    }
    top -= paperTop
    bottom = Math.max(0, bottom - paperTop)
    for (const m of marks) {
      if (m.type === 'unplaced') continue
      top = Math.min(top, m.y1, m.y2)
      bottom = Math.max(bottom, m.y1, m.y2)
    }
    return { top, bottom }
  }, [reviewing, history, marks, paperTop])

  // Review and replay frame the page together with its saved annotations.
  let fit = 1,
    layout
  const origin = navigable ? viewport.view : draft ? { left, top: paperTop } : homeView
  if (navigable) {
    fit = viewport.view.scale
    const spacing = 20 * fit * Math.max(1, Math.ceil(0.4 / fit))
    layout = {
      backgroundSize: spacing + 'px ' + spacing + 'px',
      backgroundPosition: (-origin.left * fit) % spacing + 'px ' + (-origin.top * fit) % spacing + 'px',
    }
  } else if (!question && width && height) {
    const first = log.find((e) => e.page === page && e.type === 'stroke')
    const natural = readOnly && first ? Math.max(1, Math.min(width / first.width, height / first.height)) : 1
    const right = Math.max(bounds.left + bounds.width - left, ...marks.map((m) => Math.max(m.x1 ?? 0, m.x2 ?? 0)))
    const bottom = Math.max(bounds.top + bounds.height - paperTop, ...marks.map((m) => Math.max(m.y1 ?? 0, m.y2 ?? 0)))
    fit = Math.min(natural, (lesson ? Math.max(1, width - 10) : width) / right, height / bottom)
    // Leave room beside circles at the paper edge. Clamping a pin back
    // inside that circle would hide precisely the symbol being corrected.
    if (reviewing && width > 64) {
      for (const m of marks) {
        if (m.type === 'circle') fit = Math.min(fit, (width - 30) / Math.max(m.x1, m.x2))
      }
    }
    const spacing = 20 * fit * Math.max(1, Math.ceil(0.4 / fit))
    layout = {
      ...(!draft && { maxWidth: 8192 * fit, maxHeight: 8192 * fit }),
      backgroundSize: spacing + 'px ' + spacing + 'px',
      ...(trim && {
        height: trim.bottom ? Math.ceil(trim.bottom * fit) + 20 : 0,
        marginTop: trim.bottom ? -Math.max(0, Math.floor(trim.top * fit) - 22) : 0,
      }),
    }
    if (lesson) {
      // Only inserted whitespace grows the ink surface. The independent
      // explanation below it remains in HTML, outside the raster buffer.
      layout.height += extents?.extra ?? 0
      const top = Math.min(trim.top * fit, extents?.top ?? 0)
      layout.maxWidth = 'none'
      layout.overflow = 'visible'
      layout.marginTop = Math.ceil(12 - top)
      layout.marginBottom = Math.max(0, Math.ceil((extents?.bottom ?? 0) + 16 - layout.height))
    }
  }

  function paint(stroke = current.current?.stroke, until, extend = false) {
    const canvas = board.current
    if (!canvas || !cached.current) return
    const ctx = canvas.getContext('2d')
    const live = stroke === current.current?.stroke && current.current?.live
    if (!extend || !live) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (gaps?.length) paintGaps(ctx, cached.current, pixelScale.current / fit, gaps)
      else ctx.drawImage(cached.current, 0, 0)
      if (live) {
        live.drawn = 0
        const view = renderedOrigin.current
        const scale = pixelScale.current
        const dx = ((stroke.paperX ?? 0) - view.left) * scale
        const dy = ((stroke.paperY ?? 0) - view.top) * scale
        const path = tipPath.current
        path.ownerSVGElement.setAttribute('viewBox', `0 0 ${canvas.width} ${canvas.height}`)
        path.setAttribute('transform', `translate(${dx} ${dy}) scale(${scale})`)
        path.setAttribute('stroke', inkColor(stroke.color, renderedDark.current))
      }
    }
    if (stroke) {
      drawStroke(ctx, stroke, pixelScale.current, renderedDark.current, until, placement.current?.(stroke), renderedOrigin.current, live)
      const drag = current.current
      if (drag?.shape === 'circle' && drag.stroke === stroke) {
        const [x, y] = drag.center
        const unit = canvas.width / canvas.clientWidth
        ctx.save()
        ctx.scale(pixelScale.current, pixelScale.current)
        ctx.strokeStyle = ctx.fillStyle = inkColor(stroke.color, renderedDark.current)
        ctx.lineWidth = unit / pixelScale.current
        ctx.beginPath()
        ctx.arc(x, y, 3 * ctx.lineWidth, 0, 2 * Math.PI)
        ctx.fill()
        ctx.setLineDash([4 * ctx.lineWidth, 3 * ctx.lineWidth])
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(...drag.end)
        ctx.stroke()
        ctx.restore()
      }
      if (live) {
        tipPath.current.setAttribute('stroke-width', live.width)
        tipPath.current.setAttribute('d', live.path)
      }
    }
  }

  useLayoutEffect(() => {
    if (!question) return
    placement.current = questionPlacement(content.current)
    pixelScale.current = 0 // Invalidate the buffer even if just a child reflowed.
  }, [dimensions, question])

  useLayoutEffect(() => {
    if (!question) return
    // Reserve room for annotations below the last option, including during replay.
    let bottom = 0
    for (const e of log) {
      if (e.type === 'stroke' && e.tool !== 'eraser') {
        bottom = Math.max(bottom, placement.current(e)?.bottom ?? 0)
      }
    }
    content.current.style.minHeight = bottom ? Math.ceil(bottom) + 'px' : ''
  }, [log, dimensions, question])

  useLayoutEffect(() => {
    const canvas = board.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const ratio = Math.min(
      devicePixelRatio || 1,
      3,
      8192 / Math.max(rect.width, rect.height),
      Math.sqrt(8000000 / (rect.width * rect.height))
    )
    const w = Math.ceil(rect.width * ratio),
      h = Math.ceil(rect.height * ratio)
    if (!cached.current || canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      cached.current = buffer(w, h)
      rendered.current = []
    }
    const ctx = cached.current.getContext('2d')
    // Keep committed ink in its own buffer so extending a long proof only
    // rasterizes the new strokes. Undo and page changes can rewind the buffer.
    const scale = (w * fit) / (question ? rect.width / questionZoom(canvas) : canvas.clientWidth)
    const extendsPage =
      scale === pixelScale.current &&
      origin.left === renderedOrigin.current.left && origin.top === renderedOrigin.current.top &&
      dark === renderedDark.current &&
      rendered.current.every((s, i) => visibleStrokes[i] === s)
    pixelScale.current = scale
    renderedOrigin.current = origin
    renderedDark.current = dark
    if (!extendsPage) ctx.clearRect(0, 0, w, h)
    for (let i = extendsPage ? rendered.current.length : 0; i < visibleStrokes.length; i++) {
      const stroke = visibleStrokes[i]
      if (navigable) {
        const box = strokeBounds(stroke)
        if (
          box.right < origin.left || box.bottom < origin.top ||
          box.left > origin.left + w / scale || box.top > origin.top + h / scale
        ) continue
      }
      drawStroke(ctx, stroke, scale, dark, Infinity, placement.current?.(stroke), origin)
    }
    rendered.current = visibleStrokes
    paint()
  }, [visibleStrokes, dimensions, fit, drawable, playing, dark, trim, origin.left, origin.top, navigable, gaps])

  // Replay the recorded pressure and relative timing inside each stroke.
  // Compress long pauses between operations.
  useEffect(() => {
    if (!playing) return
    if (!next) {
      setPlaying(false)
      return
    }
    const duration = next.points?.at(-1)?.[3] ?? 0
    const gap = step ? next.at - step.at - (step.points?.at(-1)?.[3] ?? 0) : 0
    const start = performance.now() + Math.min(500, Math.max(50, gap))
    const speed = Math.max(1, duration / 4000)
    let frame
    const tick = (now) => {
      const elapsed = (now - start) * speed
      if (elapsed >= duration) setCursor(count + 1)
      else {
        if (elapsed >= 0 && next.type === 'stroke') paint(next, elapsed)
        frame = requestAnimationFrame(tick)
      }
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, count, next, step])

  function finish(commitShape = false) {
    if (!current.current) return
    const { stroke, live, shape, center, end, guide } = current.current
    if (live) tipPath.current.removeAttribute('d')
    current.current = null
    if (shape) {
      if (shape === 'compass') {
        if (commitShape && guide) setCompass(guide)
        setGuide(null)
      }
      if (!commitShape || !stroke.points.length) {
        paint()
        return
      }
      if (draft && (shape === 'circle' || shape === 'compass')) fitCircle(stroke, center, end)
    }
    if (question) anchorStroke(stroke, content.current)
    onEvent(stroke)
    return stroke
  }

  // The fingers may land on different surfaces (e.g. a handwritten
  // blank and the question). Drop only a pending touch stroke on pinch.
  const cancelTouch = useEffectEvent(() => {
    pan.current = null
    if (current.current?.kind !== 'touch') return
    current.current = null
    setGuide(null)
    paint()
  })
  useLayoutEffect(() => {
    if (draft || !drawable) return
    const plane = board.current.closest('.question-zoom-plane')
    plane?.addEventListener('question-pinch-start', cancelTouch)
    return () => plane?.removeEventListener('question-pinch-start', cancelTouch)
  }, [draft, drawable])

  // The OS can interrupt a stroke without sending pointerup or even
  // lostpointercapture. Save real input and let the next contact start clean.
  const interrupt = useEffectEvent(() => {
    pan.current = null
    viewport.reset()
    finish()
  })
  useLayoutEffect(() => {
    if (!active || replay || selection || readOnly) interrupt()
  }, [active, replay, selection, readOnly])
  useEffect(() => {
    if (!active) return
    const stop = () => interrupt()
    const visibility = () => { if (document.hidden) stop() }
    window.addEventListener('blur', stop)
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', stop)
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active])

  function seek(index) {
    setPlaying(false)
    setCursor(index)
    onReplay?.(index !== null)
  }

  useLayoutEffect(() => {
    if (draft) area.current.scrollTop = 0
  }, [draft, page, reviewing, selection])

  function reveal(selector) {
    area.current?.querySelector(selector)?.scrollIntoView({ block: 'nearest' })
  }
  function choose(index, target) {
    setNote(note === index ? null : index)
    reveal('[data-' + target + '="' + index + '"]')
  }

  useEffect(() => {
    if (!active && !readOnly) seek(null)
  }, [active, readOnly])

  useEffect(() => {
    setSelection(null)
    setStage(null)
    setReviewPage(null)
    setAnnotated(true)
  }, [readOnly, result?.boardAt, readOnly && turns.at(-1)?.source])

  function openBoard(source, target) {
    finish()
    seek(null)
    setReviewPage(target)
    setStage('full')
    setSelection({ source })
    setAnnotated(true)
    setNote(null)
    if (source) requestAnimationFrame(() => reveal('[data-source="' + CSS.escape(source) + '"]'))
  }

  useImperativeHandle(ref, () => ({
    flush: finish,
    page,
    showBoard: openBoard,
    showAnnotations(target) {
      if (!hasReview) return
      seek(null)
      setSelection({ legacy: true })
      if (target) setReviewPage(target)
      setAnnotated(true)
      setNote(null)
      requestAnimationFrame(() => reveal(target ? '.draft-corrections' : '.draft-example'))
    },
    capture() {
      const stroke = finish()
      return captureFinalPages(stroke ? [...log, stroke] : log, content.current, dark)
    },
  }))

  function start(e) {
    if (inline.active) return
    const kind = e.pointerType
    const erasing = kind === 'pen' && (e.buttons & 32 || e.button === 5)
    if ((!drawable && !navigable) || (!erasing && e.button !== 0 && !(navigable && e.button === 1))) return
    const canvas = board.current
    const touch = kind === 'touch'
    const scroll = touch && fingerMoves()
    if (touch) {
      // Only suppress actual palm contacts or touches during a pen stroke.
      // A time-based lockout after pen-up swallowed entire drag gestures.
      if (current.current?.kind === 'pen' || Math.min(e.width, e.height) > 38) return
      if (e.isPrimary) pan.current = null
      if (pan.current) return
    } else if (kind === 'pen') {
      penSeen = true
      pan.current = null
    }
    if (current.current && current.current.kind === kind && e.isPrimary) finish()
    if (current.current && current.current.kind !== 'touch') return
    if (touch && !e.isPrimary && !current.current && !navigable && !scroll) return
    canvas.setPointerCapture(e.pointerId)
    e.preventDefault()
    let view = origin
    if (navigable) {
      if (viewport.start(e, !drawable || scroll)) {
        if (current.current) {
          setGuide(null)
          current.current = null
          paint()
        }
        return
      }
      // Freeze the starting frame before the new ink changes the page bounds.
      view = viewport.freeze()
    }
    if (!drawable) return
    if (touch) {
      if (!draft && (scroll || current.current?.kind === 'touch')) {
        // The second finger turns the pending line into a scroll gesture.
        // With finger writing disabled, one finger can scroll between strokes.
        setGuide(null)
        current.current = null
        paint()
        pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, scroller: canvas.closest('.question-scroll') }
        return
      }
      if (scroll || !e.isPrimary) return
    }
    // A stylus takes priority over an incidental palm contact already in flight.
    if (current.current && !(kind === 'pen' && current.current.kind === 'touch')) return
    pan.current = null
    const brush = erasing ? 'eraser' : brushTool
    const shape = !erasing && shapes[tool] ? tool : null
    const rect = canvas.getBoundingClientRect()
    const scale = navigable ? view.scale : fit
    const zoom = question ? questionZoom(canvas) : 1
    const stroke = {
      layer,
      page,
      at: Date.now(),
      type: 'stroke',
      tool: brush,
      ...(kind === 'pen' && brush === 'pen' && !shape && { smooth: true }),
      color: styles[brush].color,
      size: styles[brush].size / scale,
      width: question ? rect.width / zoom : canvas.clientWidth / scale,
      height: question ? rect.height / zoom : canvas.clientHeight / scale,
      ...(draft && { paperX: view.left, paperY: view.top }),
      points: [],
    }
    const live = stroke.smooth ? {} : null
    setGuide(null)
    current.current = { id: e.pointerId, kind, origin: e.timeStamp, stroke, live, shape, compass }
    collectSamples(e.nativeEvent, current.current, rect)
    paint()
  }

  function move(e) {
    if (navigable && viewport.move(e)) return
    if (pan.current?.id === e.pointerId) {
      const { scroller, x, y } = pan.current
      scroller?.scrollBy(x - e.clientX, y - e.clientY)
      pan.current.x = e.clientX
      pan.current.y = e.clientY
      return
    }
    if (e.pointerId !== current.current?.id) return
    const rect = board.current.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    collectSamples(e.nativeEvent, current.current, rect)
    if (current.current.shape === 'compass') setGuide(current.current.guide)
    if (e.type !== 'pointerup') paint(current.current.stroke, Infinity, true)
  }

  function end(e) {
    if (navigable && viewport.end(e)) return
    if (pan.current?.id === e.pointerId && e.type === 'pointerup') move(e)
    if (pan.current?.id === e.pointerId) pan.current = null
    if (e.pointerId !== current.current?.id) return
    if (e.type === 'pointerup') move(e)
    finish(e.type === 'pointerup')
  }

  async function switchView(action) {
    if (inline.active) {
      try { await flushNativeInk() } catch (error) { return native.notify(error.message) }
    }
    action()
  }

  function record(type, target = page) {
    if (current.current) return
    if (readOnly || selection) {
      setNote(null)
      setStage(null)
      setReviewPage(target)
    } else switchView(() => onEvent({ layer, page: target, at: Date.now(), type }))
  }

  function playPause() {
    if (count === log.length) setCursor(0)
    setPlaying(!playing)
  }

  function updateBrush(patch) {
    setStyles({ ...styles, [brushTool]: { ...styles[brushTool], ...patch } })
    for (const [key, value] of Object.entries(patch)) {
      localStorage.setItem('ink/' + layer + '/' + brushTool + '/' + key, String(value))
    }
  }

  const label = sketch ? '速绘画布' : draft ? '草稿纸' : blank ? '第 ' + blank + ' 空手写作答' : '题面圈画'
  const toolbar = (draft || drawable || instant || replay || (question && readOnly && log.length > 0)) && (
    <div
      className={'ink-tools' + (drawable || replay ? ' ink-expanded' : '')}
      hidden={instant}
      role="group"
      aria-label={label + '工具'}
    >
      {replay ? (
        <>
          <Tool icon={playing ? Pause : Play} label={playing ? '暂停回放' : '播放'} onClick={playPause} />
          <input
            type="range"
            aria-label={label + '时间线'}
            min={0}
            max={log.length}
            value={count}
            onChange={(e) => seek(Number(e.target.value))}
          />
          <div className="ink-step">
            <span>
              {count} / {log.length}
            </span>
            <small>
              {step
                ? new Date(step.at).toLocaleTimeString('zh-CN') + ' · ' + toolNames[step.tool ?? step.type]
                : '书写前'}
            </small>
          </div>
          <Tool icon={X} label="结束回放" onClick={() => seek(null)} />
        </>
      ) : (
        <>
          {inline.active ? (
            <div ref={inline.tools} className="ink-native-slot" />
          ) : drawable && (
            <>
              <Brushes
                tool={tool}
                setTool={(name) => {
                  viewport.setHand(false)
                  setTool(name)
                }}
                hand={draft && viewport.hand}
                draft={draft}
                style={styles[brushTool]}
                dark={dark}
                update={updateBrush}
                compact={!!blank}
                resetCompass={compass && (() => setCompass(null))}
              />
              <span className="ink-separator" />
              <Tool label="撤销" icon={Undo2} disabled={!history.canUndo} onClick={() => record('undo')} />
              <Tool label="重做" icon={Redo2} disabled={!history.canRedo} onClick={() => record('redo')} />
              <Tool
                label={blank ? '清空本空' : '清空本页'}
                icon={Trash2}
                disabled={!history.strokes.length}
                onClick={() => record('clear')}
              />
            </>
          )}
          {hasReview && (
            <button
              type="button"
              className="ink-note-toggle"
              aria-label={showReview && !readOnly ? '返回书写' : 'AI 板书'}
              aria-pressed={showReview}
              onClick={() => {
                if (!showReview) {
                  const here =
                    turns.some((t) => t.board.some((e) => e.page === page)) || marks.length || work?.length
                  switchView(() => openBoard(null, here ? page : firstMarked))
                } else {
                  setSelection(null)
                  setAnnotated(false)
                  setNote(null)
                  if (!readOnly) setReviewPage(null)
                }
              }}
            >
              {showReview && !readOnly ? (
                <>
                  <Pen size={16} />
                  返回书写
                </>
              ) : (
                <>
                  <MessageSquareText size={16} />
                  <span>板书</span>
                </>
              )}
            </button>
          )}
          {stages?.length > 2 && (
            <div className="ink-stages" role="group" aria-label="分步查看板书">
              {stages.map((s) => (
                <button key={s.id} type="button" aria-pressed={s.id === currentStage.id} onClick={() => setStage(s.id)}>
                  {s.label}
                </button>
              ))}
              <select aria-label="板书步骤" value={currentStage.id} onChange={(e) => setStage(e.target.value)}>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
          )}
          {draft && onAsk && (
            <button
              type="button"
              className="ink-ask"
              aria-label="追问"
              title="附上最新草稿追问"
              onClick={() => {
                finish()
                onAsk()
              }}
            >
              <MessagesSquare size={17} />
              <span>追问</span>
            </button>
          )}
          {!blank && !sketch && (
            <button
              className="ink-replay"
              type="button"
              title={'回放' + label}
              aria-label={'回放' + label}
              disabled={!log.length}
              onClick={() => switchView(() => seek(log.length))}
            >
              <CirclePlay size={17} />
              {readOnly && <span>回放{draft ? '草稿纸' : '圈画'}</span>}
            </button>
          )}
        </>
      )}
    </div>
  )
  return (
    <div className={'ink ink-' + layer + (instant ? ' ink-instant' : '')}>
      {question ? toolbarSlot && createPortal(toolbar, toolbarSlot) : toolbar}
      <div className={'ink-area' + (reviewing ? ' ink-graded' : '')} ref={area}>
        {lesson?.historical && (
          <div className="ink-history-notice">
            正在查看当时的草稿和板书
            <button
              type="button"
              className="link"
              onClick={() => {
                setSelection(null)
                setAnnotated(readOnly)
                setReviewPage(null)
              }}
            >
              返回最新
            </button>
          </div>
        )}
        <div className="ink-board" style={layout}>
          {question && (
            <div ref={content} className="ink-content" inert={drawable || replay}>
              {children}
            </div>
          )}
          <canvas
            aria-label={label}
            ref={board}
            className={inline.active ? (inline.backdrop ? 'ink-embedded' : '') : drawable || navigable ? 'ink-live' + (navigable && (viewport.hand || readOnly) ? ' ink-hand' : '') : ''}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
          />
          <svg className="ink-tip" aria-hidden="true" data-snapshot-ignore="" preserveAspectRatio="none">
            <path ref={tipPath} fill="none" strokeLinecap="round" />
          </svg>
          {drawable && !inline.active && tool === 'compass' && !(draft && viewport.hand) && (
            <CompassGuide compass={guide ?? compass} origin={origin} fit={fit} />
          )}
          {reviewing && marks.length > 0 && (
            <Annotations {...{ marks, fit, note }} choose={(i) => choose(i, 'comment')} />
          )}
          {lesson && width > 0 && (
            <TeacherBoard
              entries={currentStage.entries}
              strokes={history.strokes}
              left={left}
              top={paperTop}
              width={width}
              fit={fit}
              onBounds={setExtents}
            />
          )}
        </div>
        {reviewing && !lesson && <Working {...{ marks, work, note }} choose={(i) => choose(i, 'pin')} />}
      </div>
      {draft && (
        <div className="ink-pages">
          {navigable && (
            <div className="ink-navigation" role="group" aria-label={label + '视图'} title="滚轮平移，按住 Ctrl 或 ⌘ 滚动缩放">
              {drawable && <Tool icon={Hand} label="拖动平移" aria-pressed={viewport.hand} onClick={() => viewport.setHand(!viewport.hand)} />}
              <Tool icon={Minus} label={'缩小' + label} disabled={fit <= minZoom} onClick={() => viewport.zoom(0.8)} />
              <button type="button" className="ink-zoom" title="恢复到 100%" aria-label="恢复到 100%" onClick={() => viewport.zoom(1 / fit)}>
                {fit < 0.005 ? '<1' : Math.round(fit * 100)}%
              </button>
              <Tool icon={Plus} label={'放大' + label} disabled={fit >= maxZoom} onClick={() => viewport.zoom(1.25)} />
              <Tool icon={Focus} label="显示全部笔迹" onClick={() => viewport.setView(overview)} />
            </div>
          )}
          {!sketch && (
            <>
              <Tool
                label="上一页"
                icon={ChevronLeft}
                disabled={replay || page === 1}
                onClick={() => record('page', page - 1)}
              />
              <span>
                {page} / {pages} 页
              </span>
              <Tool
                label="下一页"
                icon={ChevronRight}
                disabled={replay || page === pages}
                onClick={() => record('page', page + 1)}
              />
              {!readOnly && (
                <Tool
                  label={pages < maxPages ? '添加草稿纸' : '最多 8 页'}
                  icon={Plus}
                  disabled={!drawable || pages >= maxPages}
                  onClick={() => record('page', pages + 1)}
                />
              )}
              {onAskRegion && !replay && !lesson?.historical && (
                <DraftRegionButton
                  page={page}
                  log={log}
                  strokes={history.strokes}
                  prepare={open => {
                    finish()
                    switchView(open)
                  }}
                  onAsk={onAskRegion}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
