import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'

const pageUrl = (page) => page === 'dashboard' ? '/' : '/#' + page

// Keep private identifiers out of the URL. Advancing within a practice replaces
// its entry, so Back returns to the page the student started from.
export function usePageHistory({ userId, spaceId, spaces, page, practice, lessonId, busy, restore }) {
  const entry = useRef(null)
  const session = page === 'practice' ? practice?.session.id : undefined
  const position = page === 'practice' ? practice?.item.position : undefined
  useLayoutEffect(() => {
    if (!userId || !spaceId) return
    const next = { userId, spaceId, page, session, position, lessonId: page === 'lessons' ? lessonId : undefined }
    const previous = entry.current
    const push = previous?.userId === userId && (previous.page !== page ||
      previous.spaceId !== spaceId || (previous.session != null && previous.session !== session))
    next.index = (previous?.index ?? history.state?.index ?? 0) + Number(push)
    history[push ? 'pushState' : 'replaceState'](next, '', pageUrl(page))
    entry.current = next
    if (push) window.scrollTo(0, 0)
    if (!document.querySelector('dialog[open]')) {
      document.querySelector('main')?.focus({ preventScroll: true })
    }
  }, [userId, spaceId, page, session, position, lessonId])

  const onPop = useEffectEvent(async ({ state }) => {
    const previous = entry.current
    if (!previous || previous.index === state?.index) return
    const undo = () => {
      entry.current = previous
      if (Number.isInteger(state?.index)) history.go(previous.index - state.index)
      else history.replaceState(previous, '', pageUrl(previous.page))
    }
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
    if (busy || dialog) {
      undo()
      if (!busy) dialog?.dispatchEvent(new Event('cancel', { cancelable: true }))
      return
    }
    // A previous account's location must not be restored after logout.
    const target = state?.userId === userId && spaces.some(s => s.id === state.spaceId) ? state :
      { userId, spaceId, page: 'dashboard', index: state?.index ?? previous.index }
    entry.current = target
    if (!await restore(target)) undo()
    else if (target !== state) history.replaceState(target, '', '/')
  })
  useEffect(() => {
    const pop = (event) => onPop(event)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
}
