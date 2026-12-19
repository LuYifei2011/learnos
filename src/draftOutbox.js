// A page change doesn't edit the page. Any other web operation retires the
// editable layer, including an undo that reveals an older native stroke.
export function drawingEdits(events, edit) {
  const changes = {}
  for (const event of events) {
    if (event.type !== 'page') changes[event.layer + '/' + event.page] = null
  }
  if (edit) changes[edit.key] = edit.drawing
  return changes
}

export function applyDrawings(current, changes) {
  const next = { ...current }
  for (const [key, drawing] of Object.entries(changes)) {
    if (drawing) next[key] = drawing
    else delete next[key]
  }
  return next
}

// A conflicting server revision may supply an archive newer than the journal
// prefix used for recovery. Older offline records may lack tombstones entirely.
export function restoreDrawings(events, server, local) {
  const drawings = { ...server, ...local?.packet?.drawings, ...local?.drawings }
  const retained = {}
  if (!Object.keys(drawings).length) return retained
  for (let i = events.length - 1; i >= 0; i--) {
    const { layer, page, type, native } = events[i]
    if (type === 'page') continue
    const key = layer + '/' + page
    const drawing = drawings[key]
    if (!drawing) continue
    if (native && drawing.id === native.id && Number.isSafeInteger(native.count) && native.count > 0)
      retained[key] = drawing
    delete drawings[key]
  }
  return retained
}

// Retries resend the exact same packet and saveId. Keep subsequent archives
// separate so acknowledging an earlier edit cannot erase another on that page.
export function beginSave(outbox, saveId) {
  const { state, revision, events, timeline, version, drawings = {} } = outbox
  outbox.packet = { saveId, state, revision, events, timeline, version }
  if (Object.keys(drawings).length) outbox.packet.drawings = drawings
  outbox.drawings = {}
}

export function acknowledge(outbox, revision) {
  const sent = outbox.packet
  return {
    revision,
    state: outbox.state,
    baseCount: outbox.baseCount + sent.events.length,
    baseTimeline: outbox.baseTimeline + sent.timeline.length,
    events: outbox.events.slice(sent.events.length),
    timeline: outbox.timeline.slice(sent.timeline.length),
    drawings: outbox.drawings ?? {},
    dirty: sent.version !== outbox.version,
    version: outbox.version,
  }
}

// A drawing packet contains a full editable archive. Give successive pen
// lifts time to coalesce on the network, but never delay the local backup.
// Explicit flushes (leaving, handing in, asking the tutor) drain all edits.
export function draftSaver(current, sync) {
  let flight, quiet, deadline
  function cancel() {
    clearTimeout(quiet)
    clearTimeout(deadline)
    quiet = deadline = undefined
  }
  async function save(automatic) {
    cancel()
    while (current().dirty) {
      flight ??= sync().finally(() => { flight = undefined })
      await flight
      // If another pen lift already scheduled a follow-up, let its quiet
      // period run. A slow connection shouldn't force one PUT per edit.
      if (automatic && quiet !== undefined) return
      cancel()
    }
    return current().revision
  }
  const automatic = () => save(true).catch(() => {}) // sync exposes the pending status for retry.
  return {
    schedule(archive) {
      clearTimeout(quiet)
      quiet = setTimeout(automatic, archive ? 1400 : 500)
      deadline ??= setTimeout(automatic, 5000)
    },
    flush: () => save(false),
    cancel,
  }
}
