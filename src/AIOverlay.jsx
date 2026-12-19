import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { AIActivity } from './AIActivity'
import './aiOverlay.css'

const OverlayContext = createContext(null)

// Keep the overlay above setup and worksheet dialogs, even when the view
// that started the request is replaced by its result.
export function AIOverlayProvider({ children }) {
  const [task, setTask] = useState(null)
  return (
    <OverlayContext.Provider value={setTask}>
      {children}
      <Overlay task={task} />
    </OverlayContext.Provider>
  )
}

export function useAIOverlay(title, detail, cancel) {
  const setTask = useContext(OverlayContext)
  useLayoutEffect(() => {
    if (!title) return
    setTask({ title, detail, cancel })
    return () => setTask(null)
  }, [title, detail, cancel, setTask])
}

function Overlay({ task }) {
  const dialog = useRef(null)
  const [visible, setVisible] = useState(false)
  const active = !!task
  const waiting = !!task?.cancel
  useLayoutEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }
    const timer = setTimeout(() => setVisible(true), 400)
    return () => clearTimeout(timer)
  }, [active])

  // Waiting for an unfinished worksheet question must block repeat input
  // immediately. In the other flows the underlying form is already inert.
  const open = active && (visible || waiting)
  useLayoutEffect(() => {
    if (!open) return
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [open])

  // Keep the last frame for the closing transition without delaying the
  // result or keeping the new page inert.
  const [last, setLast] = useState(null)
  useLayoutEffect(() => {
    if (active && visible) setLast(task)
    if (!active) {
      const timer = setTimeout(() => setLast(null), 250)
      return () => clearTimeout(timer)
    }
  }, [task, active, visible])
  const content = open ? task : last
  return (
    <dialog className="ai-overlay" ref={dialog} aria-labelledby="ai-task"
      data-visible={active && visible}
      onCancel={e => { e.preventDefault(); task?.cancel?.() }}>
      {content && <div className="ai-stage">
        <div role="status" aria-atomic="true">
          <div id="ai-task"><AIActivity>{content.title}</AIActivity></div>
          {content.detail && <div className="ai-detail">{content.detail}</div>}
        </div>
        {content.cancel && <button className="btn" onClick={content.cancel}>取消等待</button>}
      </div>}
    </dialog>
  )
}
