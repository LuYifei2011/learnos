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

function floatingState(value, panel, names = [panel, 'chat']) {
  const positions = {}
  const sizes = {}
  for (const name of names) {
    const point = value?.positions?.[name]
    if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
      const clamp = (n) => Math.max(0, Math.min(1, n))
      positions[name] = { x: clamp(point.x), y: clamp(point.y) }
    }
    const size = value?.sizes?.[name]
    if (Number.isFinite(size?.width) && size.width > 0 && Number.isFinite(size?.height) && size.height > 0) {
      sizes[name] = { width: size.width, height: size.height }
    }
  }
  const visible = typeof value?.[panel] === 'boolean' ? value[panel] : panel === 'question'
  return { [panel]: visible, chat: value?.chat === true, positions, ...(Object.keys(sizes).length && { sizes }) }
}

export const deskNames = ['question', 'answer', 'draft', 'chat']

export function deskLayout(saved) {
  const list = (value, fallback) => Array.isArray(value)
    ? [...new Set(value.filter(n => deskNames.includes(n)))] : fallback
  const order = list(saved?.order, [])
  const detached = list(saved?.detached, ['draft', 'chat'])
  const { positions, sizes } = floatingState(saved, 'draft', deskNames)
  return {
    order: order.length === deskNames.length ? order : [...deskNames],
    detached, positions, sizes,
    front: detached.includes(saved?.front) ? saved.front : detached.at(-1),
    draft: saved?.draft === true, chat: saved?.chat === true,
    columns: Number.isInteger(saved?.columns) && saved.columns >= 32 && saved.columns <= 68 ? saved.columns : 50,
    rows: Number.isInteger(saved?.rows) && saved.rows >= 32 && saved.rows <= 68 ? saved.rows : 50,
  }
}

// This preference survives leaving a question. Keep it separate from the
// active exercise so it never reopens a lesson or carries over a prompt.
function layoutKey({ userId, spaceId }) {
  return userId && spaceId && 'practice/layout/' + JSON.stringify([userId, spaceId])
}

function splitPanes(saved) {
  // The original divider preference was shared by all accounts.
  let legacy
  if (!saved) {
    try { legacy = Number(localStorage.getItem('divider')) } catch { /* Use the default width. */ }
  }
  const ratio = (value, fallback) => Number.isInteger(value) && value >= 32 && value <= 68 ? value : fallback
  return {
    ...(saved?.leftHanded === true && { leftHanded: true }),
    ...(saved?.pairParts === true && { pairParts: true }),
    ...(!saved?.separate && saved?.inStem === true && { inStem: true }),
    ...(['direct','large','manual'].includes(saved?.writingMode) && { writingMode: saved.writingMode }),
    ...(saved?.separate === true && { separate: true }),
    ...(saved?.desk && { desk: deskLayout(saved.desk) }),
    ...(Number.isInteger(saved?.question) && saved.question >= 20 && saved.question <= 70 && { question: saved.question }),
    ...(Number.isInteger(saved?.paper) && saved.paper >= 20 && saved.paper <= 80 && { paper: saved.paper }),
    direction: ['columns', 'rows', 'triple'].includes(saved?.direction) ? saved.direction : 'auto',
    columns: ratio(saved?.columns ?? legacy, 58),
    rows: ratio(saved?.rows, 50),
  }
}

export function savePracticeLayout(session, layout) {
  const id = layoutKey(session)
  const { expanded, questionExpanded, tab, floating, front, questionFloating, questionFront, panes } = layout
  // Expanding the tutor is temporary. A cold launch can still restore it
  // from the active scene, but the next exercise uses the last study layout.
  if (!id || (expanded && tab === 'chat')) return
  try {
    localStorage.setItem(id, JSON.stringify({ expanded, questionExpanded, floating, front, questionFloating, questionFront, panes }))
  } catch { /* Switching layouts also works without device storage. */ }
}

export function initialPracticeLayout(session, scene) {
  const id = layoutKey(session)
  let saved = scene
  if (id && !saved) {
    try { saved = JSON.parse(localStorage.getItem(id)) } catch { /* Use split view. */ }
  }
  const questionExpanded = saved?.questionExpanded === true
  return {
    panes: splitPanes(saved?.panes),
    tab: saved?.tab === 'chat' ? 'chat' : 'draft',
    expanded: !questionExpanded && saved?.expanded === true,
    mobileSide: !questionExpanded && saved?.mobileSide === true,
    questionExpanded,
    floating: floatingState(saved?.floating, 'question'),
    front: saved?.front === 'question' ? 'question' : 'chat',
    questionFloating: floatingState(saved?.questionFloating, 'draft'),
    questionFront: saved?.questionFront === 'draft' ? 'draft' : 'chat',
  }
}

function readingPosition(value) {
  if (!Number.isFinite(value?.top) || value.top < 0) return
  if (!Number.isFinite(value.width) || value.width <= 0 || !Number.isFinite(value.range) || value.range <= 0)
    return { top: value.top }
  return { top: value.top, width: value.width, range: value.range }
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
    ...initialPracticeLayout(session, saved.item ? saved : undefined),
    focus: !!saved.focus, attach: !!saved.attach,
    chat: typeof saved.chat?.latest === 'string' && Number.isFinite(saved.chat.top)
      ? { latest: saved.chat.latest, top: Math.max(0, saved.chat.top) } : undefined,
    scrollTop: Number.isFinite(saved.scrollTop) ? Math.max(0, saved.scrollTop) : 0,
    reading: {
      ...(saved.reading?.paper && { paper: readingPosition(saved.reading.paper) }),
      split: readingPosition(saved.reading?.split),
      question: readingPosition(saved.reading?.question),
      ...(saved.reading?.stacked && { stacked: readingPosition(saved.reading.stacked) }),
    },
    message: !sent && typeof saved.message === 'string' ? saved.message.slice(0, 8000) : '',
    attachments, request: sent ? undefined : saved.request, selection: sent ? undefined : saved.selection,
    draftKey: saved.draftKey,
    save(patch) {
      Object.assign(this, patch)
      try { localStorage.setItem(key, JSON.stringify(this)) } catch { /* Keep writing even if full. */ }
    },
  }
}
