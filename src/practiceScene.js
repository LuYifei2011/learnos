import { get } from 'idb-keyval'

// Only the native client's active exercise is bookmarked. The answer, current
// draft page and handwriting stay in the existing journal and drawing archives.
const key = 'ipad/practice'

export function readPracticeScene(userId, spaceId) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (saved?.userId === userId && saved.spaceId === spaceId &&
        typeof saved.session === 'string' && typeof saved.item === 'string' &&
        Number.isInteger(saved.position) && saved.position >= 0) return saved
  } catch { /* Corrupt or unavailable device storage must not block startup. */ }
}

export function clearPracticeScene() {
  try { localStorage.removeItem(key) } catch { /* Best effort. */ }
}

export function editablePractice(session, item) {
  return item && !item.result && !item.submittedAt && !session.submittedAt && !session.progress?.done
}

function matchesPracticeScene(saved, session) {
  return saved && session && saved.userId === session.userId && saved.spaceId === session.spaceId &&
    saved.session === session.id && session.items[saved.position]?.id === saved.item
}

export async function restorePracticeScene(saved, sessions, api) {
  const session = sessions.find(s => s.id === saved.session)
  // Opening the next slot could generate a question. Only open an existing,
  // matching item. If another device submitted it, show the ordinary recovery
  // dialog only when this device still has an unsent draft.
  if (!matchesPracticeScene(saved, session)) return
  const base = 'draft/' + saved.item
  const draftKey = typeof saved.draftKey === 'string' && saved.draftKey.startsWith(base + '/') ? saved.draftKey : base
  let pending
  const hasDraft = async () => {
    try {
      pending ??= get(draftKey)
      return (await pending)?.dirty
    } catch { return false }
  }
  if (!editablePractice(session, session.items[saved.position]) && !await hasDraft()) return
  const path = '/practice/' + session.id
  const view = session.currentId === saved.item
    ? await api(path)
    : await api(path + '/open', { position: saved.position })
  if (!matchesPracticeScene(saved, view.session) || view.item.id !== saved.item) return
  const recoveringDraft = !editablePractice(view.session, view.item)
  if (recoveringDraft && !await hasDraft()) return
  if (draftKey !== base) sessionStorage.setItem(base, draftKey)
  return { ...view, recoveringDraft }
}

function floatingState(value) {
  if (!value) return
  const positions = {}
  for (const name of ['question', 'chat']) {
    const point = value.positions?.[name]
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
      const clamp = (n) => Math.max(0, Math.min(1, n))
      positions[name] = { x: clamp(point.x), y: clamp(point.y) }
    }
  }
  return { question: !!value.question, chat: !!value.chat, positions }
}

export function practiceScene(session, item) {
  const { userId, spaceId } = session
  const previous = readPracticeScene(userId, spaceId)
  const saved = previous?.item === item.id && matchesPracticeScene(previous, session) ? previous : {}
  // A response can reach the server just before WebKit exits. Do not restore
  // an already answered question in the composer or send anything on boot.
  const sent = saved.request && item.chat.some(pair => pair.requestId === saved.request)
  const attachments = !sent && Array.isArray(saved.attachments) ? saved.attachments.filter(file =>
    /^[a-f0-9-]+$/i.test(file?.id) && typeof file.name === 'string' && typeof file.mime === 'string'
  ).slice(0, 6) : []
  return {
    userId, spaceId, session: session.id, item: item.id, position: item.position,
    tab: saved.tab === 'chat' ? 'chat' : 'draft',
    focus: !!saved.focus, expanded: !!saved.expanded, mobileSide: !!saved.mobileSide,
    floating: floatingState(saved.floating), attach: !!saved.attach,
    front: saved.front === 'question' ? 'question' : 'chat',
    chat: typeof saved.chat?.latest === 'string' && Number.isFinite(saved.chat.top)
      ? { latest: saved.chat.latest, top: Math.max(0, saved.chat.top) } : undefined,
    scrollTop: Number.isFinite(saved.scrollTop) ? Math.max(0, saved.scrollTop) : 0,
    message: !sent && typeof saved.message === 'string' ? saved.message.slice(0, 8000) : '',
    attachments, request: sent ? undefined : saved.request, selection: sent ? undefined : saved.selection,
    draftKey: saved.draftKey,
    save(patch) {
      Object.assign(this, patch)
      try { localStorage.setItem(key, JSON.stringify(this)) } catch { /* Keep writing even if full. */ }
    },
  }
}
