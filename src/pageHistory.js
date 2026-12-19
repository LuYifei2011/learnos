// The practice landing page and the answer sheet share #practice. Only
// opening/leaving a session or switching sessions adds a history entry.
export function pageTransition(previous, saved, target) {
  const current = previous || saved
  const sameUser = current?.userId === target.userId
  const samePlace = sameUser && current.spaceId === target.spaceId &&
    current.page === target.page && current.session === target.session
  const push = !!previous && sameUser && !samePlace
  const index = (current?.index ?? 0) + Number(push)
  const origin = push ? previous.page : samePlace ? current.origin : undefined
  return { push, state: { ...target, origin, index } }
}
