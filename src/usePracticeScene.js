import { useLayoutEffect, useState } from 'react'
import { useAttachments } from './Attachments'

export function usePracticeScene(scene, sheet, ready, { tab, mobileSide, expanded, attach, floating, front }) {
  useLayoutEffect(() => {
    scene?.save({ tab, mobileSide, expanded, attach, floating, front })
  }, [scene, tab, mobileSide, expanded, attach, floating, front])

  useLayoutEffect(() => {
    if (!scene || !ready) return
    const panel = sheet.current
    // If another tab owned the default outbox, useDraft selected a private
    // key. A cold launch loses sessionStorage but preserves IndexedDB.
    scene.save({ draftKey: sessionStorage.getItem('draft/' + scene.item) })
    const y = scene.scrollTop
    // Wait for the question's images and formulas to lay out. Stop trying as
    // soon as the learner takes over, including when the content got shorter.
    let restoring = y > 0
    const stop = () => {
      restoring = false
      observer.disconnect()
    }
    const restore = () => {
      if (!restoring) return
      panel.scrollTop = y
      if (panel.scrollTop >= y - 1) stop()
    }
    const observer = new ResizeObserver(restore)
    if (restoring) {
      observer.observe(panel)
      const question = panel.querySelector('.question-body')
      if (question) observer.observe(question)
      restore()
    }
    const remember = () => {
      if (!restoring && panel.scrollTop !== scene.scrollTop) scene.save({ scrollTop: panel.scrollTop })
    }
    panel.addEventListener('scroll', remember)
    panel.addEventListener('pointerdown', stop)
    panel.addEventListener('wheel', stop)
    panel.addEventListener('keydown', stop)
    return () => {
      stop()
      panel.removeEventListener('scroll', remember)
      panel.removeEventListener('pointerdown', stop)
      panel.removeEventListener('wheel', stop)
      panel.removeEventListener('keydown', stop)
    }
  }, [scene, ready, sheet])
}

export function useTutorDraft(scene, sending) {
  const [message, setMessage] = useState(scene?.message || '')
  const files = useAttachments(scene?.attachments || [], sending)
  const { attachments } = files
  useLayoutEffect(() => {
    if (!scene) return
    const edited = message !== scene.message || attachments !== scene.attachments
    scene.save({ message, attachments, ...(!sending && edited && { request: undefined }) })
  }, [scene, message, attachments, sending])
  return { message, setMessage, files }
}
