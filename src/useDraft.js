import { useEffect, useState, useRef } from 'react'
import { prepareExcerpts } from './excerpts'
import { get, set, del } from 'idb-keyval'
import { api, requestId } from './api'
import { acknowledge, applyDrawings, beginSave, draftSaver, drawingEdits, restoreDrawings } from './draftOutbox'

export function useDraft(item, blocking, submitted = false) {
  const readOnly = submitted || !!item.result
  const baseKey = 'draft/' + item.id
  const key = useRef(sessionStorage.getItem(baseKey) || baseKey)
  const [state, setState] = useState(item.state)
  const [events, setEvents] = useState(item.events)
  const [drawings, setDrawings] = useState(() => restoreDrawings(item.events, item.drawings))
  const [status, setStatus] = useState('saved')
  const [problem, setProblem] = useState('')
  const [ready, setReady] = useState(false)
  const [recovery, setRecovery] = useState(null)
  const box = useRef({
    revision: item.revision,
    state: item.state,
    events: [],
    drawings: {},
    timeline: [],
    version: 0,
    baseCount: item.events.length,
    baseTimeline: item.timeline.length,
  })
  const [saver] = useState(() => draftSaver(() => box.current, sync))
  const started = useRef(null)
  function duration() {
    return (
      box.current.state.elapsed + (started.current === null ? 0 : Math.round(performance.now() - started.current))
    )
  }
  function backup() {
    const b = box.current
    const task = b.dirty ? set(key.current, { ...b }) : del(key.current)
    return task.catch(() => setProblem('浏览器本地备份不可用，请保持联网并确认同步成功。'))
  }
  function update(patch = {}, event, edit) {
    if (readOnly) return
    const b = box.current
    b.state = { ...b.state, ...patch, elapsed: duration() }
    if (started.current !== null) started.current = performance.now()
    b.version++
    b.dirty = true
    if (event || edit) {
      // Back up a complete PencilKit edit in one packet, including any
      // undos before the new strokes. Never sync an intermediate page.
      const changes = Array.isArray(event) ? event : event ? [event] : []
      b.events = [...b.events, ...changes]
      setEvents((list) => [...list, ...changes])
      const delta = drawingEdits(changes, edit)
      if (Object.keys(delta).length) {
        b.drawings = { ...b.drawings, ...delta }
        setDrawings(current => applyDrawings(current, delta))
      }
    }
    if (Object.keys(patch).length) {
      const type = 'paused' in patch ? (patch.paused ? 'pause' : 'resume') : Object.keys(patch)[0]
      const entry = { at: Date.now(), type, patch }
      const last = b.timeline.at(-1)
      // Batch consecutive keystrokes while preserving distinct answers across saves.
      if (type === 'answer' && !b.packet && last?.type === type && entry.at - last.at < 400)
        b.timeline = b.timeline.slice(0, -1)
      b.timeline = [...b.timeline, entry]
    }
    setState(b.state)
    setStatus('saving')
    backup()
    saver.schedule(edit?.drawing)
  }
  async function sync() {
    const b = box.current
    if (!b.dirty) return b.revision
    if (!b.packet) {
      beginSave(b, requestId())
      // A fast PUT can finish during a reload. Persist its exact saveId
      // first so restore can recognize that revision as our own.
      await backup()
    }
    try {
      const { revision } = await api('/items/' + item.id, b.packet, 'PUT')
      box.current = acknowledge(b, revision)
      backup()
      setProblem('')
      setStatus(box.current.dirty ? 'saving' : 'saved')
      return revision
    } catch (e) {
      setStatus('pending')
      setProblem(e.message)
      throw e
    }
  }
  function background() {
    saver.flush().catch(() => {})
  }
  function stop() {
    if (started.current !== null) {
      update()
      started.current = null
    }
  }
  useEffect(() => {
    let alive = true
    let release
    const closed = new Promise((resolve) => {
      release = resolve
    })
    async function restore() {
      try {
        let local = await get(key.current)
        try {
          await prepareExcerpts([...item.events, ...(local?.events ?? [])])
        } catch {
          setProblem('部分题面摘录未能载入，请重新打开练习。')
        }
        if (!alive || !local) return
        if (local.packet && local.packet.saveId === item.saveId) local = acknowledge(local, item.revision)
        if (!local.dirty) {
          await del(key.current)
          return
        }
        const conflict = local.revision !== item.revision || readOnly
        const base = conflict ? item.events.slice(0, local.baseCount) : item.events
        const restoredEvents = [...base, ...local.events]
        const restoredDrawings = restoreDrawings(restoredEvents, item.drawings, local)
        if (conflict) {
          const edited = local.packet?.drawings || Object.keys(local.drawings ?? {}).length
          if (local.events.length || local.timeline.length || edited)
            setRecovery({
              state: local.state,
              events: restoredEvents,
              drawings: restoredDrawings,
              timeline: [...item.timeline.slice(0, local.baseTimeline).filter((e) => e.patch), ...local.timeline],
            })
          return
        }
        box.current = local
        setEvents(restoredEvents)
        setDrawings(restoredDrawings)
        setState(local.state)
        background()
      } catch {
        setProblem('浏览器本地备份不可用，请保持联网并确认同步成功。')
      } finally {
        if (alive) setReady(true)
      }
    }
    // Tabs must not clear each other's unacknowledged strokes when a save succeeds.
    if (navigator.locks)
      navigator.locks
        .request(key.current, { ifAvailable: true }, async (lock) => {
          if (!alive) return
          if (!lock) {
            key.current = baseKey + '/' + requestId()
            sessionStorage.setItem(baseKey, key.current)
          }
          await restore()
          if (lock) await closed
        })
        .catch(restore)
    else restore()
    window.addEventListener('online', background)
    return () => {
      alive = false
      release()
      window.removeEventListener('online', background)
      saver.cancel()
    }
  }, [])
  const running = ready && !recovery && !blocking && !state.paused && !readOnly
  useEffect(() => {
    function visibility() {
      if (document.hidden || !running) {
        stop()
        background()
      } else if (started.current === null) started.current = performance.now()
    }
    visibility()
    const timer = setInterval(() => {
      if (started.current !== null && duration() - box.current.state.elapsed >= 15000) update()
    }, 1000)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [running])
  return {
    state,
    events,
    drawings,
    duration,
    status,
    problem,
    ready,
    update,
    stop,
    flush: saver.flush,
    background,
    recovery,
    acceptServer: async () => {
      await del(key.current)
      setRecovery(null)
    },
    exportDraft: () =>
      JSON.stringify({ ...item, state: box.current.state, events, drawings, pending: box.current.timeline, ...recovery }),
  }
}
