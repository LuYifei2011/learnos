import { useLayoutEffect, useRef, useState } from 'react'
import { CornerDownRight } from 'lucide-react'
import { questionZoom } from './questionZoom'
import { Rich } from './Rich'
import './optionNote.css'

// Never wrap or split the original text nodes. Saved handwriting is anchored
// to their DOM paths and character offsets.
function quoteRects(root, quote) {
  if (!quote) return []
  const parts = []
  let text = ''
  function visit(node) {
    const start = text.length
    if (node.nodeType === Node.TEXT_NODE) text += node.data
    else if (node.matches?.('.katex')) {
      // Measure only the typeset expression, not its hidden MathML copy.
      text += '$' + (node.querySelector('annotation')?.textContent ?? '') + '$'
    } else {
      for (const child of node.childNodes) visit(child)
      return
    }
    parts.push({ node, start, end: text.length })
  }
  visit(root)
  if (!text.includes(quote)) quote = quote.replace(/^(\*\*?|__?|~~|\x60)(.+)\1$/, '$2')
  quote = quote.replace(/^\\\((.+)\\\)$/, (_, latex) => '$' + latex.trim() + '$')
  const from = text.indexOf(quote)
  if (from < 0 || from !== text.lastIndexOf(quote)) return []
  const to = from + quote.length
  const boxes = []
  for (const { node, start, end } of parts) {
    if (start >= to || end <= from) continue
    if (node.nodeType === Node.TEXT_NODE) {
      const range = document.createRange()
      range.setStart(node, Math.max(from, start) - start)
      range.setEnd(node, Math.min(to, end) - start)
      boxes.push(...range.getClientRects())
    } else {
      for (const base of node.querySelectorAll('.katex-html > :is(.base, .katex-base)'))
        boxes.push(base.getBoundingClientRect())
    }
  }
  // Group adjacent fragments on the same line. A wrapped phrase needs one
  // ring on each line; a single bounding box would also circle unrelated text.
  const clip = root.getBoundingClientRect()
  const lines = []
  for (const box of boxes) {
    const left = Math.max(clip.left, box.left)
    const right = Math.min(clip.right, box.right)
    if (right <= left || !box.height) continue
    const { top, bottom } = box
    const last = lines.at(-1)
    if (last && top < last.bottom - 2 && bottom > last.top + 2 && left <= last.right + 3) {
      last.right = Math.max(right, last.right)
      last.left = Math.min(left, last.left)
      last.top = Math.min(top, last.top)
      last.bottom = Math.max(bottom, last.bottom)
    } else lines.push({ left, right, top, bottom })
  }
  return lines
}

export function OptionNote({ note, label }) {
  const ref = useRef()
  const [rings, setRings] = useState([])
  useLayoutEffect(() => {
    const option = ref.current.parentElement
    const body = option.querySelector('.rich')
    function measure() {
      if (!option.clientWidth) return
      const boxes = quoteRects(body, note.quote)
      const pad = boxes.length ? 2 : 5
      if (!boxes.length) boxes.push(option.querySelector('.option-letter').getBoundingClientRect())
      const zoom = questionZoom(option)
      const origin = option.getBoundingClientRect()
      setRings(
        boxes.map((box) => ({
          left: (box.left - origin.left) / zoom - option.clientLeft - pad - 1,
          top: (box.top - origin.top) / zoom - option.clientTop - pad,
          width: (box.right - box.left) / zoom + 2 * pad + 2,
          height: (box.bottom - box.top) / zoom + 2 * pad,
        }))
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(option)
    observer.observe(body)
    // A typeset formula can move later words without resizing the paragraph.
    for (const base of body.querySelectorAll('.katex-html > :is(.base, .katex-base)')) observer.observe(base)
    document.fonts.ready.then(() => {
      if (ref.current?.parentElement === option) measure()
    })
    body.addEventListener('scroll', measure, true)
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      body.removeEventListener('scroll', measure, true)
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [note, label])

  return (
    <div
      className="option-note"
      data-snapshot-ignore
      role="note"
      aria-label={'AI 批注 ' + note.code + (note.quote ? '「' + note.quote + '」' : '')}
      ref={ref}
    >
      {rings.map((style, i) => (
        <span key={i} className="option-ring" aria-hidden="true" style={style} />
      ))}
      {note.kind === 'explain' ? <b>不选</b> : <CornerDownRight size={16} aria-hidden="true" />}
      <Rich text={note.correction} />
    </div>
  )
}
