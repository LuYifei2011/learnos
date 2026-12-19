import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Check, Notebook } from 'lucide-react'
import { Modal } from './ui'
import './draftPaper.css'

const labels = { blank: '白纸', dots: '点阵', lines: '横线', grid: '方格' }
const storageKey = 'ink/draft/paperStyle'
const listeners = new Set()

function readPaper() {
  try {
    const value = localStorage.getItem(storageKey)
    if (Object.hasOwn(labels, value)) return value
  } catch { /* Keep the preference in memory when storage is unavailable. */ }
  return 'dots'
}

let current = readPaper()
function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function update(value) {
  if (value === current) return
  current = value
  listeners.forEach(render => render())
}
function select(value) {
  update(value)
  try { localStorage.setItem(storageKey, value) } catch { /* In-memory only. */ }
}
window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) update(readPaper())
})

export function usePaperStyle() {
  return [useSyncExternalStore(subscribe, () => current), select]
}

// WebKit rounds the size of each tiled background to a device pixel. Draw
// continuous repeats instead so a fractional zoom cannot accumulate drift
// between the marks and their grid lines at the far end of a page.
export function paperBackground(style, scale = 1, { left = 0, top = 0 } = {}) {
  const pitch = 20 * scale * Math.max(1, Math.ceil(0.5 / scale))
  function rules(direction, origin, ink = 'var(--line)', gap = 'transparent', width = 0) {
    const p = (-origin * scale) % pitch
    return `repeating-linear-gradient(to ${direction},
      ${gap} ${p - width - 1}px,
      ${ink} ${p - width}px ${p + width}px,
      ${gap} ${p + width + 1}px ${p - width - 1 + pitch}px)`
  }
  let image = 'none'
  if (style === 'lines') image = rules('bottom', top)
  if (style === 'grid') image = rules('bottom', top) + ', ' + rules('right', left)
  if (style === 'dots') {
    // Reveal a vertical rule only where it crosses a horizontal opening.
    image = rules('bottom', top, 'transparent', 'var(--surface)', 0.4) + ', ' +
      rules('right', left, 'var(--stroke)', 'transparent', 0.4)
  }
  return { backgroundColor: 'var(--surface)', backgroundImage: image, backgroundSize: '100% 100%' }
}

export function DraftPaperButton({ value, onChange }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="draft-paper-trigger" aria-label="草稿纸背景"
        title={'草稿纸背景 · ' + labels[value]} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Notebook size={17} strokeWidth={1.8} />
      </button>
      {open && createPortal(
        <Modal title="草稿纸背景" onClose={() => setOpen(false)}>
          <div className="draft-paper-picker">
            {Object.entries(labels).map(([style, label]) => (
              <button type="button" key={style} aria-label={label} aria-pressed={value === style}
                onClick={() => { onChange(style); setOpen(false) }}>
                <span aria-hidden="true" style={paperBackground(style, .65)} />
                {label}
                {value === style && <Check size={17} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <small className="muted">应用到本机的所有草稿页。批改和追问截图不含底纹。</small>
        </Modal>,
        document.body
      )}
    </>
  )
}
