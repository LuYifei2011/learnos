import { useRef, useState } from 'react'
import { EditorModal } from './ui'
import { Ink } from './Ink'
import { historyAt, sketchImage } from './inkHistory'
import { flushNativeInk } from './useNativeInk'

const hasInk = (events) => historyAt(events, 1).strokes.some((stroke) => stroke.tool !== 'eraser')

export function SketchAttachment({ attach, close }) {
  const board = useRef()
  const journal = useRef([])
  const [events, setEvents] = useState([])
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const bridge = window.webkit?.messageHandlers?.learnOSInk

  function record(change) {
    setError('')
    journal.current = journal.current.concat(change)
    setEvents(journal.current)
  }

  // PencilKit delivers batches after pen-up. Close and export must include
  // the final batch even if the automatic callback hasn't run yet.
  async function flush() {
    board.current.flush()
    if (bridge) await flushNativeInk()
    return journal.current
  }

  async function checkChanges() {
    try {
      return hasInk(await flush())
    } catch (e) {
      setError(e.message)
      return true
    }
  }

  async function add() {
    setExporting(true)
    try {
      const png = await sketchImage(await flush())
      attach(new File([png], '速绘.png', { type: 'image/png' }))
    } catch (e) {
      setError(e.message)
      setExporting(false)
    }
  }

  return (
    <EditorModal
      wide
      title="速绘"
      hasChanges={() => hasInk(journal.current)}
      checkChanges={checkChanges}
      onClose={exporting ? undefined : close}
      action={
        <button type="button" className="btn primary ml" disabled={!hasInk(events) || exporting} onClick={add}>
          {exporting ? '正在生成…' : '添加到附件'}
        </button>
      }
    >
      <div className="sketch-board" inert={exporting}>
        <Ink
          ref={board}
          layer="draft"
          sketch
          active
          native={bridge && { bridge, sketch: true, notify: setError }}
          events={events}
          onEvent={record}
        />
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </EditorModal>
  )
}
