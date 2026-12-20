import { useLayoutEffect, useRef, useState } from 'react'
import { useAttachments } from './Attachments'
import { questionZoom } from './questionZoom'
import { savePracticeLayout } from './practiceScene'

export function usePracticeScene(scene, sheet, ready, {
  session, tab, mobileSide, expanded, attach, floating, front, questionExpanded, questionFloating, questionFront, panes, stacked, separate,
}) {
  const { userId, spaceId } = session
  useLayoutEffect(() => {
    const layout = { tab, expanded, floating, front, questionExpanded, questionFloating, questionFront, panes }
    savePracticeLayout({ userId, spaceId }, layout)
    scene?.save({ ...layout, mobileSide, attach })
  }, [scene, userId, spaceId, tab, mobileSide, expanded, attach, floating, front, questionExpanded, questionFloating, questionFront, panes])

  useLayoutEffect(() => {
    if (!scene || !ready) return
    // If another tab owned the default outbox, useDraft selected a private
    // key. A cold launch loses sessionStorage but preserves IndexedDB.
    scene.save({ draftKey: sessionStorage.getItem('draft/' + scene.item) })
  }, [scene, ready])

  // Keep a separate reading position for each split direction and fullscreen. A long question
  // can fit on one screen when expanded, clamping scrollTop to zero.
  const reading = useRef(null)
  const previous = useRef(null)
  useLayoutEffect(() => {
    if (!ready || expanded || (mobileSide && !questionExpanded)) return
    const panel = sheet.current
    const plane = panel.querySelector('.question-zoom-plane')
    const name = separate ? 'paper' : questionExpanded ? 'question' : stacked ? 'stacked' : 'split'
    const positions = reading.current ??= { ...scene?.reading }
    // On the first visit to a layout, carry over the other view's progress.
    // Older iPad bookmarks only recorded an absolute scrollTop.
    positions[name] ??= positions[previous.current] ?? positions.split ?? positions.stacked ??
      positions.question ?? { top: scene?.scrollTop ?? 0 }
    previous.current = name
    let width, range, applied
    const extent = () => Math.max(0, panel.scrollHeight - panel.clientHeight)
    const restore = () => {
      if (questionZoom(plane) !== 1 || !panel.clientWidth || !panel.clientHeight) return
      width = panel.clientWidth
      range = extent()
      const position = positions[name]
      const top = position.range && width !== position.width ? position.top / position.range * range : position.top
      panel.scrollTop = Math.min(range, top)
      applied = panel.scrollTop
    }
    const remember = () => {
      // Layout can cause a scroll event before the resize observer runs.
      // Neither that clamp nor our own restoration is a new reading position.
      if (questionZoom(plane) !== 1 || !range || panel.clientWidth !== width || extent() !== range) return
      const top = Math.max(0, Math.min(range, panel.scrollTop))
      if (top === applied) return
      applied = top
      positions[name] = { top, width, range }
      scene?.save({ scrollTop: top, reading: positions })
    }
    function unzoom() {
      // A rotation can reflow the question while restoration is suspended.
      if (questionZoom(plane) === 1 && (panel.clientWidth !== width || extent() !== range)) restore()
    }
    const observer = new ResizeObserver(restore)
    observer.observe(panel)
    const question = panel.querySelector('.question-body')
    if (question) observer.observe(question)
    restore()
    scene?.save({ reading: positions })
    panel.addEventListener('scroll', remember)
    panel.addEventListener('question-zoom-change', unzoom)
    return () => {
      observer.disconnect()
      panel.removeEventListener('scroll', remember)
      panel.removeEventListener('question-zoom-change', unzoom)
    }
  }, [scene, ready, sheet, expanded, mobileSide, questionExpanded, stacked, separate])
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
