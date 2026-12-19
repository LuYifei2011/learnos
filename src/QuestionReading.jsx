import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus } from 'lucide-react'
import { Modal } from './ui'
import { flushNativeInk } from './useNativeInk'
import './questionReading.css'

const modes = { width: '适合宽度', fit: '适合整题', actual: '实际大小' }
const presets = [75, 90, 100, 115, 130, 150, 200]
const minimum = presets[0]
const maximum = presets.at(-1)

function readPreference(id) {
  try {
    const value = id && JSON.parse(localStorage.getItem(id))
    if (typeof value === 'string' && Object.hasOwn(modes, value)) return value
    if (Number.isInteger(value) && value >= minimum && value <= maximum) return value
  } catch { /* Device storage can be unavailable. */ }
  return 'actual'
}

// Choices also runs this when the typeface loads. A fit trial has to include
// the same one/two-column decision as the final rendered answer.
export function measureChoices(options) {
  if (!options.offsetWidth) return
  options.classList.add('measure-choices')
  const width = Math.max(...Array.from(options.children, (choice) => choice.offsetWidth))
  options.classList.remove('measure-choices')
  options.style.setProperty('--choice-width', width + 2 + 'px')
}

function setScale(body, percent) {
  body.style.setProperty('--reading-scale', percent / 100)
  const options = body.querySelector('.options')
  if (options?.style.getPropertyValue('--choice-width')) measureChoices(options)
}

function fitReading(panel, body, whole) {
  // Aim for about 40 full-width characters per line on a wide display.
  // Shrink below 100% only for a long question or an unbreakable element.
  const target = Math.max(100, Math.min(150, Math.round(body.clientWidth / (40 * 18) * 100)))
  const style = getComputedStyle(panel)
  const height = panel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  const scrollables = Array.from(body.querySelectorAll('.rich, .rich table, .rich pre, .katex-display'))
  const last = body.lastElementChild
  function fits(percent) {
    setScale(body, percent)
    // The writable sheet has a viewport-sized minimum height. Measure its
    // contents in layout pixels, independent of the pinch transform.
    if (whole && last.offsetTop + last.offsetHeight > height) return false
    return scrollables.every(el => el.scrollWidth <= el.clientWidth + 1)
  }
  if (fits(target)) return target
  // Finish all trials before painting. At the readable lower bound long
  // content remains scrollable, including tables and displayed equations.
  let low = minimum
  let high = target - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (fits(mid)) low = mid
    else high = mid - 1
  }
  setScale(body, low)
  return low
}

function applyReading(panel, value, onChange) {
  const body = panel.querySelector('.question-body')
  const mode = typeof value === 'number' ? 'custom' : value
  body.dataset.reading = mode
  function update(percent) {
    body.dataset.readingPercent = percent
    onChange(percent)
  }
  if (mode === 'actual' || mode === 'custom') {
    const percent = mode === 'actual' ? 100 : value
    setScale(body, percent)
    update(percent)
    return
  }

  let frame
  function fit() {
    if (body.clientWidth && panel.clientHeight) update(fitReading(panel, body, mode === 'fit'))
  }
  function queue() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(fit)
  }
  fit()
  const observer = new ResizeObserver(queue)
  observer.observe(panel)
  for (const child of body.children) observer.observe(child)
  document.fonts.addEventListener('loadingdone', queue)
  return () => {
    observer.disconnect()
    document.fonts.removeEventListener('loadingdone', queue)
    cancelAnimationFrame(frame)
  }
}

function ReadingMenu({ onExcerpt, value, percent, choose, visualZoom, onZoom, close }) {
  const [custom, setCustom] = useState(String(percent))
  const size = Number(custom)
  const valid = Number.isInteger(size) && size >= minimum && size <= maximum
  return (
    <Modal title="题目阅读大小" onClose={close}>
      <div className="question-reading-menu">
        {onExcerpt && <button type="button" className="btn" onClick={() => { close(); onExcerpt() }}>摘录题面</button>}
        <div className="reading-heading">阅读比例 <strong>{percent}%</strong></div>
        <div className="reading-modes" role="group" aria-label="阅读模式">
          {Object.entries(modes).map(([name, label]) => (
            <button key={name} aria-pressed={value === name} onClick={() => choose(name)}>{label}</button>
          ))}
        </div>
        <div className="reading-presets" role="group" aria-label="阅读比例">
          {presets.map(preset => (
            <button key={preset} aria-pressed={value === preset} onClick={() => choose(preset)}>{preset}%</button>
          ))}
        </div>
        <form onSubmit={event => {
          event.preventDefault()
          if (valid) choose(size)
        }}>
          <label>
            <span>自定义比例 <small className="muted">{minimum}% – {maximum}%</small></span>
            <input type="number" inputMode="numeric" required min={minimum} max={maximum}
              aria-label="自定义阅读比例" value={custom} onChange={event => setCustom(event.target.value)} />
            %
          </label>
          <button type="submit" className="btn" disabled={!valid}>应用</button>
        </form>
        {onZoom && (
          <div className="reading-zoom" role="group" aria-label="局部放大比例">
            <div className="reading-heading">
              局部放大
              <button aria-label="缩小局部" disabled={visualZoom <= 1}
                onClick={() => onZoom(Math.max(1, visualZoom - .25))}><Minus size={18} /></button>
              <strong aria-live="polite">{Math.round(visualZoom * 100)}%</strong>
              <button aria-label="放大局部" disabled={visualZoom >= 4}
                onClick={() => onZoom(Math.min(4, visualZoom + .25))}><Plus size={18} /></button>
            </div>
            <div className="reading-zoom-presets">
              {[1, 1.5, 2, 3, 4].map(scale => (
                <button key={scale} aria-pressed={visualZoom === scale} onClick={() => onZoom(scale)}>
                  {scale * 100}%
                </button>
              ))}
            </div>
            <small className="muted">双指缩放查看细节，双击题面空白处还原。</small>
          </div>
        )}
      </div>
    </Modal>
  )
}

function ReadingControl({ onExcerpt, id, itemId, sheet, ready, onResetZoom, onZoom, visualZoom = 1, notify }) {
  const [value, setValue] = useState(() => readPreference(id))
  const [percent, setPercent] = useState(100)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!ready) return
    if (sheet.current) return applyReading(sheet.current, value, setPercent)
    // The header can mount before React attaches the question scroll ref.
    let dispose
    const frame = requestAnimationFrame(() => {
      if (sheet.current) dispose = applyReading(sheet.current, value, setPercent)
    })
    return () => {
      cancelAnimationFrame(frame)
      dispose?.()
    }
  }, [itemId, sheet, ready, value])

  async function choose(next) {
    try { await flushNativeInk() } catch (error) {
      setOpen(false)
      return notify(error.message)
    }
    onResetZoom()
    setValue(next)
    setOpen(false)
    if (id) {
      try { localStorage.setItem(id, JSON.stringify(next)) } catch { /* Retain the in-memory setting. */ }
    }
  }

  return (
    <>
      <button className="iconBtn question-reading-trigger" aria-label="题目阅读大小"
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        title={'题目阅读大小 · ' + percent + '%'}>Aa</button>
      {open && createPortal(
        <ReadingMenu onExcerpt={onExcerpt} value={value} percent={percent} visualZoom={visualZoom}
          onZoom={onZoom} choose={choose} close={() => setOpen(false)} />,
        document.body
      )}
    </>
  )
}

export function QuestionReading({ session: { userId, spaceId }, questionExpanded, ...props }) {
  const id = userId && spaceId && 'practice/reading/' + JSON.stringify([userId, spaceId, questionExpanded])
  return <ReadingControl key={id} id={id} {...props} />
}
