import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown, ArrowUp, Check, ChevronDown, Circle, DraftingCompass,
  Eraser, Eye, EyeOff, Highlighter, Pen, Pin, PinOff, RectangleHorizontal, Ruler, Settings2,
} from 'lucide-react'
import { Modal } from './ui'
import { inkColor, inkPalette } from './inkHistory'
import './inkBrushes.css'

export const toolNames = {
  pen: '书写',
  marker: '荧光笔',
  eraser: '橡皮擦',
  undo: '撤销',
  redo: '重做',
  clear: '清空',
  page: '翻页',
}
const tools = { pen: Pen, marker: Highlighter, eraser: Eraser }
export const shapes = {
  compass: { icon: DraftingCompass, label: '圆规', hint: '先取长，再绕圆心画弧' },
  circle: { icon: Circle, label: '整圆', hint: '从圆心拖到圆周' },
  line: { icon: Ruler, label: '线段', hint: '从起点拖到终点' },
  rectangle: { icon: RectangleHorizontal, label: '矩形', hint: '拖动对角线' },
}
const sizes = { pen: [1.5, 2.5, 4], marker: [10, 16, 22], eraser: [12, 24, 36] }

const sizeNames = ['细', '中', '粗']
const touchKey = 'ink/ignoreTouch'
function read(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
let fallbackMode
export const touchMode = () => fallbackMode ?? read(touchKey) ?? 'auto'

function TouchMode({ draft }) {
  const [mode, setMode] = useState(touchMode)
  return (
    <>
      <label>
        单指操作
        <select value={mode} onChange={e => {
          const value = e.target.value
          try {
            if (value === 'auto') localStorage.removeItem(touchKey)
            else localStorage.setItem(touchKey, value)
            fallbackMode = undefined
          } catch { fallbackMode = value }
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

export function Tool({ icon: Icon, label, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      <Icon size={17} strokeWidth={1.8} />
    </button>
  )
}

const layerNames = { draft: '草稿纸', question: '题面圈画', blank: '手写填空', sketch: '速绘' }
const defaults = (layer) => layer === 'blank' ? ['pen', 'eraser', 'marker'] : ['pen', 'marker', 'eraser', 'shape']

// A pinned shortcut keeps its own color and width even as the regular tool changes.
const presetId = (name, style) => [name, style.color, style.size].join('/')
function preset(id) {
  const [name, color, width] = id.split('/')
  if (!['pen', 'marker'].includes(name) || !Object.hasOwn(inkPalette, color)) return
  const size = Number(width)
  if (sizes[name].includes(size) && id === presetId(name, { color, size })) return { name, color, size }
}

function loadBrushes(layer, key) {
  const styles = {
    pen: { size: 2.5, color: layer === 'question' ? '#e14347' : '#273149' },
    marker: { size: 16, color: '#ffc412' },
    eraser: { size: 24, color: '#8893a5' },
  }
  let saved
  try { saved = JSON.parse(read(key)) } catch { /* Ignore damaged settings. */ }
  for (const name of Object.keys(styles)) {
    // Import the original per-tool preferences on the first visit.
    const path = 'ink/' + layer + '/' + name
    const color = saved?.styles?.[name]?.color ?? read(path + '/color')
    const size = saved?.styles?.[name]?.size ?? Number(read(path + '/size'))
    if (typeof color === 'string' && Object.hasOwn(inkPalette, color)) styles[name].color = color
    if (sizes[name].includes(size)) styles[name].size = size
  }
  const base = defaults(layer)
  const order = Array.isArray(saved?.order) ? [...new Set([...saved.order, ...base])].filter(id =>
    typeof id === 'string' && (base.includes(id) || preset(id))) : base
  const hidden = Array.isArray(saved?.hidden) ? order.filter(id => saved.hidden.includes(id)) : []
  // Reopen with a writing tool, never an eraser.
  const last = saved?.last === 'marker' ? 'marker' : 'pen'
  return { tool: last, last, order, hidden, styles }
}

export function useBrushes(layer) {
  const key = 'ink/' + layer + '/tools'
  const [state, setState] = useState(() => loadBrushes(layer, key))
  const { tool, styles } = state
  const brushTool = shapes[tool] ? 'pen' : tool
  // Multiple handwritten blanks can be mounted at the same time.
  useEffect(() => {
    if (layer !== 'blank') return
    const sync = e => setState(e.detail)
    window.addEventListener(key, sync)
    return () => window.removeEventListener(key, sync)
  }, [layer, key])

  function change(patch) {
    const next = { ...state, ...patch }
    setState(next)
    if (layer === 'blank') window.dispatchEvent(new CustomEvent(key, { detail: next }))
    const { last, order, hidden, styles } = next
    try { localStorage.setItem(key, JSON.stringify({ last, order, hidden, styles })) } catch { /* Keep this session's tools. */ }
  }

  return {
    ...state, layer, brushTool,
    select(id) {
      const pin = preset(id)
      const tool = pin?.name ?? id
      change({
        tool,
        ...(['pen', 'marker'].includes(tool) && { last: tool }),
        ...(pin && { styles: { ...styles, [tool]: { color: pin.color, size: pin.size } } }),
      })
    },
    update(patch) { change({ styles: { ...styles, [brushTool]: { ...styles[brushTool], ...patch } } }) },
    arrange(order, hidden = state.hidden) { change({ order, hidden: hidden.filter(id => order.includes(id)) }) },
  }
}

function toolInfo(id, dark) {
  if (id === 'shape') return { icon: DraftingCompass, label: '作图工具' }
  const pin = preset(id)
  if (!pin) return { icon: tools[id], label: toolNames[id] }
  const { name, color, size } = pin
  const label = dark && color === '#273149' ? '白色' : inkPalette[color].label
  const index = sizes[name].indexOf(size)
  return {
    icon: tools[name], className: 'ink-pinned', style: { color: inkColor(color, dark), '--sample': 1 + 2 * index + 'px' },
    label: (name === 'marker' ? '常用荧光笔' : '常用笔') + ' · ' + label + ' · ' + sizeNames[index],
  }
}

function Customize({ brushes, dark, slots, close }) {
  const { order, arrange, hidden, layer } = brushes
  function reset() {
    arrange([...order.filter(preset), ...defaults(layer)], [])
  }
  function move(index, delta) {
    const next = [...order]
    next.splice(index + delta, 0, ...next.splice(index, 1))
    arrange(next)
  }
  return createPortal(
    <Modal title="自定义工具栏" onClose={close} action={
      <button type="button" className="link ml" onClick={reset}>恢复默认</button>
    }>
      <div className="ink-customize">
        <p className="muted">{layerNames[layer]}最多显示 {slots} 项。未显示的工具仍可在「笔触设置」中使用。恢复默认会保留常用笔。</p>
        {order.map((id, index) => {
          const { icon: Icon, label, style } = toolInfo(id, dark)
          const isHidden = hidden.includes(id)
          return (
            <div key={id} className={'ink-tool-row' + (isHidden ? ' muted' : '')}>
              <Icon style={style} size={18} />
              <span>{label}</span>
              <Tool label={'上移' + label} icon={ArrowUp} disabled={!index} onClick={() => move(index, -1)} />
              <Tool label={'下移' + label} icon={ArrowDown} disabled={index === order.length - 1} onClick={() => move(index, 1)} />
              <Tool label={(isHidden ? '显示' : '隐藏') + label} icon={isHidden ? EyeOff : Eye}
                onClick={() => arrange(order, isHidden ? hidden.filter(item => item !== id) : [...hidden, id])} />
            </div>
          )
        })}
      </div>
    </Modal>, document.body
  )
}

// Let the palette extend past a short floating window or zoomed answer field.
function Palette({ shapes, children }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel.showPopover) return
    panel.showPopover()
    function place() {
      const anchor = panel.parentElement.getBoundingClientRect()
      const above = anchor.top
      const below = innerHeight - anchor.bottom
      const flip = below < panel.scrollHeight + 16 && above > below
      panel.style.maxHeight = Math.max(96, (flip ? above : below) - 16) + 'px'
      panel.style.top = (flip ? above - panel.offsetHeight - 8 : anchor.bottom + 8) + 'px'
      panel.style.left = Math.max(8, Math.min(anchor.left, innerWidth - panel.offsetWidth - 8)) + 'px'
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(panel)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
      panel.hidePopover()
    }
  }, [])
  return <div ref={ref} popover="manual" className={'ink-palette' + (shapes ? ' ink-shapes' : '')}>{children}</div>
}

export function Brushes({ brushes, onSelect, dark, hand, resetCompass }) {
  const { tool, brushTool, layer, styles, select, update, order, hidden, arrange } = brushes
  const [open, setOpen] = useState(false)
  const shape = !hand && shapes[tool]
  const style = styles[brushTool]
  const pin = presetId(brushTool, style)
  const pinned = order.includes(pin)
  const slots = layer === 'blank' ? 2 : 4
  const shown = order.filter(id => !hidden.includes(id)).slice(0, slots)
  const more = order.filter(id => !shown.includes(id))
  const anchor = useRef(null)
  useEffect(() => {
    if (!open || open === 'customize') return
    const close = e => {
      if (!anchor.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  function choose(name) {
    onSelect()
    select(name)
    setOpen(false)
  }
  function shortcut(id) {
    if (id === 'shape') return (
      <Tool key={id} icon={shape?.icon ?? DraftingCompass}
        label={shape ? '作图工具 · ' + shape.label : '作图工具'}
        aria-pressed={!!shape} aria-expanded={open === 'shape'}
        onClick={() => setOpen(open !== 'shape' && 'shape')} />
    )
    const selected = !hand && !shape && id === (pinned ? pin : tool)
    return (
      <Tool key={id} {...toolInfo(id, dark)} aria-pressed={selected}
        onClick={() => {
          choose(id)
          if (selected && open !== 'brush') setOpen('brush')
        }} />
    )
  }
  return (
    <div
      className="ink-brushes"
      ref={anchor}
      onKeyDown={e => {
        if (open && e.key === 'Escape' && open !== 'customize') {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      {shown.map(shortcut)}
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
        <Palette shapes>
          {resetCompass && (
            <button type="button" onClick={() => {
              resetCompass()
              choose('compass')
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
              onClick={() => choose(name)}
            >
              <Icon size={18} />
              {label}
              <small>{name === 'compass' && resetCompass ? '沿用上次开口' : hint}</small>
            </button>
          ))}
        </Palette>
      )}
      {open === 'brush' && (
        <Palette>
          {!!more.length && <div className="ink-more-tools">{more.map(shortcut)}</div>}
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
            {sizes[brushTool].map((size, i) => (
              <button type="button" aria-pressed={style.size === size} key={size} onClick={() => update({ size })}>
                <i style={{ height: 2 + i * 3 }} />
                {sizeNames[i]}
              </button>
            ))}
          </div>
          <div className="ink-shortcuts">
            {tool !== 'eraser' && (
              <button type="button" onClick={() => arrange(pinned ? order.filter(id => id !== pin) : [pin, ...order])}>
                {pinned ? <PinOff size={16} /> : <Pin size={16} />}
                {pinned ? '取消固定常用笔' : '固定为常用笔'}
              </button>
            )}
            <button type="button" aria-haspopup="dialog" onClick={() => setOpen('customize')}>
              <Settings2 size={16} />
              自定义工具栏
            </button>
          </div>
          <TouchMode draft={layer === 'draft' || layer === 'sketch'} />
        </Palette>
      )}
      {open === 'customize' && <Customize brushes={brushes} dark={dark} slots={slots} close={() => setOpen(false)} />}
    </div>
  )
}
