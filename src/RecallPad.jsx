import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Brain, Keyboard, PenLine } from 'lucide-react'
import { Ink } from './Ink'
import { historyAt } from './inkHistory'
import { flushNativeInk } from './useNativeInk'
import './recallPad.css'

const modes = [
  ['think', Brain, '默想'],
  ['type', Keyboard, '键入'],
  ['write', PenLine, '手写'],
]
// Keep the input preference between cards, never the responses.
let lastMode = 'think'

export function RecallPad({ revealed, notify, ref }) {
  const [mode, setMode] = useState(lastMode)
  const [text, setText] = useState('')
  const [events, setEvents] = useState([])
  const board = useRef(null)
  const input = useRef(null)
  const previous = useRef(mode)
  const bridge = window.webkit?.messageHandlers?.learnOSInk

  // Focus after explicitly selecting the keyboard, not when a fresh card
  // opens with that preference and the prompt may still need to be read.
  useLayoutEffect(() => {
    if (previous.current !== mode) input.current?.focus()
    previous.current = mode
  }, [mode])

  async function flush() {
    if (!board.current) return
    board.current.flush()
    if (bridge) await flushNativeInk()
  }
  useImperativeHandle(ref, () => ({ flush }))

  async function choose(next) {
    if (next === mode) return
    if (mode === 'write') {
      try { await flush() } catch (error) { return notify(error.message) }
    }
    lastMode = next
    setMode(next)
  }

  const showInk = revealed ? historyAt(events, 1).strokes.some(s => s.tool !== 'eraser') : mode === 'write'
  if (revealed && !showInk && !text.trim()) return null
  return (
    <div className="recall-pad">
      {revealed ? <small className="muted">我的回答</small> : (
        <div className="recall-methods" role="group" aria-label="回忆方式">
          {modes.map(([key, Icon, label]) => (
            <button key={key} type="button" aria-pressed={key === mode} onClick={() => choose(key)}>
              <Icon size={16} />{label}
            </button>
          ))}
          {mode !== 'think' && <small className="muted">仅供本次对照，不上传</small>}
        </div>
      )}
      {revealed && text.trim() && <p>{text}</p>}
      {!revealed && mode === 'type' && (
        <textarea ref={input} rows={3} aria-label="我的回答" placeholder="写下你想起来的答案"
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          value={text} onChange={e => setText(e.target.value)} />
      )}
      {/* PencilKit sketches have no archive. Keep the canvas mounted and
          measured when switching methods so its ink stays editable. */}
      {(showInk || (!revealed && events.length > 0)) && (
        <div className="recall-paper" role="group" aria-label="手写默写" inert={!showInk}>
          <Ink ref={board} layer="draft" sketch active readOnly={revealed}
            native={bridge && { bridge, sketch: true, notify }}
            events={events} onEvent={change => setEvents(prev => prev.concat(change))} />
        </div>
      )}
    </div>
  )
}
