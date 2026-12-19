import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { pageTransition } from './pageHistory'

const pageUrl = (page) => page === 'dashboard' ? '/' : '/#' + page

// Keep private identifiers out of the URL. Advancing within a practice replaces
// its entry, so Back returns to the page the student started from.
export function usePageHistory({ userId, spaceId, spaces, page, practice, lessonId, visit, busy, restore }) {
  const entry = useRef(null)
  const [origin, setOrigin] = useState()
  const leavingDialog = useRef(false)
  // Search text, scroll positions and thread pointers stay in this tab.
  const visits = useRef(new Map())
  const session = page === 'practice' ? practice?.session.id : undefined
  const position = page === 'practice' ? practice?.item.position : undefined
  useLayoutEffect(() => {
    if (!userId || !spaceId) return
    const { push, state } = pageTransition(entry.current, history.state, {
      userId, spaceId, page, session, position, lessonId: page === 'lessons' ? lessonId : undefined,
    })
    if (entry.current?.userId !== userId) visits.current.clear()
    visits.current.set(state.index, visit)
    setOrigin(state.origin)
    history[push ? 'pushState' : 'replaceState'](state, '', pageUrl(page))
    entry.current = state
    if (push) window.scrollTo(0, 0)
    if (!document.querySelector('dialog[open]')) {
      document.querySelector('main')?.focus({ preventScroll: true })
    }
  }, [userId, spaceId, page, session, position, lessonId, visit])

  // The list views already restore their filter-specific positions. For
  // other pages, wait for lazy content to fill the viewport on Back/Forward.
  useLayoutEffect(() => {
    if (!userId || !spaceId || session || ['history', 'mistakes', 'causes', 'library', 'assistant'].includes(page)) return
    const y = visit.scrollY || 0
    const remember = () => { visit.scrollY = window.scrollY }
    const observer = new ResizeObserver(() => {
      window.scrollTo(0, y)
      if (window.scrollY >= y) observer.disconnect()
    })
    window.scrollTo(0, y)
    if (window.scrollY < y) observer.observe(document.querySelector('main'))
    const stop = () => observer.disconnect()
    window.addEventListener('scroll', remember)
    window.addEventListener('pointerdown', stop)
    window.addEventListener('wheel', stop)
    window.addEventListener('keydown', stop)
    return () => {
      stop()
      window.removeEventListener('scroll', remember)
      window.removeEventListener('pointerdown', stop)
      window.removeEventListener('wheel', stop)
      window.removeEventListener('keydown', stop)
    }
  }, [userId, spaceId, page, session, lessonId, visit])

  const onPop = useEffectEvent(async ({ state }) => {
    const previous = entry.current
    const explicit = leavingDialog.current
    leavingDialog.current = false
    if (!previous || previous.index === state?.index) return
    const undo = () => {
      entry.current = previous
      if (Number.isInteger(state?.index)) history.go(previous.index - state.index)
      else history.replaceState(previous, '', pageUrl(previous.page))
    }
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
    if (busy || (dialog && !explicit)) {
      undo()
      if (!busy) dialog?.dispatchEvent(new Event('cancel', { cancelable: true }))
      return
    }
    // A previous account's location must not be restored after logout.
    const target = state?.userId === userId && spaces.some(s => s.id === state.spaceId) ? state :
      { userId, spaceId, page: 'dashboard', index: state?.index ?? previous.index }
    entry.current = target
    if (!await restore({ ...target, visit: target === state ? visits.current.get(target.index) : undefined })) undo()
    else if (target !== state) history.replaceState(target, '', '/')
  })
  useEffect(() => {
    const pop = (event) => onPop(event)
    const restoration = history.scrollRestoration
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('popstate', pop)
      history.scrollRestoration = restoration
    }
  }, [])

  function back() {
    // Saving from Pause or leaving a worksheet report is an explicit exit.
    // Browser Back still dismisses the dialog first.
    if (busy || leavingDialog.current) return
    leavingDialog.current = true
    history.back()
  }
  return { origin, back }
}
