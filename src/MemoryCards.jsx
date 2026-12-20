import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight, ChartNoAxesCombined, CheckCircle2, ChevronRight, Eye, History, Layers, ListFilter, MoreHorizontal,
  Pencil, Plus, RefreshCw, Sparkles, Trash2, X,
} from 'lucide-react'
import { api } from './api'
import { CardEditor, CardPicture } from './CardEditor'
import { CardPrompt } from './CardPrompt'
import { CardGenerator } from './MakeCard'
import { RecallPad } from './RecallPad'
import { Rich } from './Rich'
import { Modal, studyDate } from './ui'
import { searchText } from '../shared/topics'
import { cardKinds, cardTopicFields, cardTopics, ratings, retryMinutes } from '../shared/cards'
import './memoryCards.css'

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const time = at => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
const normalize = s => searchText(s).toLowerCase()
const label = card => [card.subject, cardTopics(card).join('、'), cardKinds[card.kind]].filter(Boolean).join(' · ')
const summary = card => card.front.replace(/!\[[^\]]*\]\([^)]+\)/g, '〔图片〕').split('\n\n')[0]
const wait = days => days === 0 ? retryMinutes + ' 分钟后' : days === 1 ? '明天' : days + ' 天后'

function timing(card, today) {
  if (!card.lastDay) return '新卡'
  if (card.due) return card.dueDate < today ? '已逾期' : '待复习'
  if (card.retryAt) return (card.dueDate > today ? '明天 ' : '') + time(card.retryAt) + ' 重试'
  return card.dueDate
}

function Results({ rows }) {
  return (
    <div className="recall-counts row wrap">
      {Object.entries(ratings).reverse().map(([key, name]) => (
        <span key={key} data-rating={key}>{name} <b>{rows.filter(r => r.rating === key).length}</b></span>
      ))}
    </div>
  )
}

function RecallSession({ path, queue, free, onClose }) {
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [graded, setGraded] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pad = useRef(null)
  const panel = useRef(null)
  const answer = useRef(null)
  const card = queue[index]
  const total = queue.length
  useLayoutEffect(() => {
    const dialog = panel.current.closest('dialog')
    dialog.scrollTop = 0
    dialog.querySelector('h2')?.focus({ preventScroll: true })
  }, [index])
  useEffect(() => {
    if (!revealed) return
    const section = answer.current
    const dialog = section.closest('dialog')
    const available = dialog.clientHeight - dialog.querySelector('.modal-head').offsetHeight
    section.scrollIntoView({ block: section.offsetHeight > available ? 'start' : 'nearest' })
  }, [revealed])

  async function reveal() {
    setBusy(true)
    setError('')
    try {
      await pad.current?.flush()
      setRevealed(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function next(rating) {
    setError('')
    setBusy(true)
    try {
      if (rating) {
        const result = await api(path + '/' + card.id + '/review', { rating, revision: card.revision, timeZone: timeZone() })
        setGraded([...graded, result])
      }
      setRevealed(false)
      setIndex(index + 1)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const title = free ? '自由回忆' : '主动回忆'
  const retry = graded.find(r => r.retryAt)
  return (
    <Modal wide title={title} onClose={busy ? undefined : onClose}
      action={card && <span className="muted ml" aria-live="polite">{index + 1} / {total}</span>}>
      <div className="recall-session stack" ref={panel}>
        {card ? <>
          {total > 1 && <progress aria-label="本轮进度" max={total} value={index + 1} />}
          <div className="row spread wrap">
            <small className="muted">{revealed ? label(card) : card.subject + ' · ' + cardKinds[card.kind]}</small>
            {free ? <small className="muted">不记录自评和排期</small> :
              <small className="blue">{card.lastDay ? '到期复习' : '新卡'}</small>}
          </div>
          <div className="recall-question" key={card.id}>
            <CardPrompt {...{ card, revealed }} />
            {card.kind === 'image' && <CardPicture imageId={card.imageId} masks={card.masks} revealed={revealed} />}
          </div>
          <RecallPad key={'pad-' + card.id} ref={pad} revealed={revealed} notify={setError} />
          <div className="stack" ref={answer}>
            {revealed && <div className="recall-answer">
              <small>参考答案</small>
              <Rich text={card.back} />
            </div>}
            {error && <span role="alert" className="error">{error}</span>}
            {revealed && !free ?
              <div className="recall-ratings" role="group" aria-label="自评并安排下次复习">
                {Object.entries(ratings).map(([key, name]) =>
                  <button key={key} data-rating={key} disabled={busy} onClick={() => next(key)}>
                    <strong>{name}</strong>
                    <small>{wait(key === 'again' ? 0 : key === 'hard' ? 1 : card.nextDays)}</small>
                  </button>)}
              </div> :
              <button className="btn primary" disabled={busy} onClick={revealed ? () => next() : reveal}>
                {revealed ? <>{index + 1 === total ? '完成' : '下一张'}<ArrowRight /></> : <><Eye />查看答案</>}
              </button>}
            {!free && total > 1 && <button className="quiet" disabled={busy} onClick={() => next()}>跳过，稍后再看</button>}
          </div>
        </> : <div className="recall-finish stack" role="status">
          <CheckCircle2 size={36} className="mastered" />
          <h2>{free ? '已回忆 ' + total + ' 张卡片' : '本轮已自评 ' + graded.length + ' 张'}</h2>
          {!free && <Results rows={graded} />}
          {!free && total > graded.length && <small>跳过的 {total - graded.length} 张仍在待复习列表。</small>}
          {retry && <small>忘记的卡片会在自评 {retryMinutes} 分钟后再次到期。</small>}
          {graded.length === 1 && total === 1 && !retry && <small>下次复习 · {graded[0].dueDate}</small>}
          <button className="btn primary" onClick={onClose}>返回卡片</button>
        </div>}
      </div>
    </Modal>
  )
}

function ManageCard({ path, card, today, edit, remove, practice, close }) {
  const [rows, setRows] = useState()
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api(path + '/' + card.id + '/reviews').then(setRows).catch(e => setError(e.message))
  }, [card.id, path])
  async function discard() {
    setBusy(true)
    try {
      await remove()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Modal title={confirm ? '删除这张记忆卡片？' : '卡片详情'} onClose={busy ? undefined : close}>
      <div className="card-details stack">
        <small className="muted">{label(card)}</small>
        <CardPrompt card={card} />
        {card.kind === 'image' && <CardPicture imageId={card.imageId} masks={card.masks} />}
        {confirm ? <>
          <p>这张卡片和它的全部自评记录将一并删除，周报也会更新。删除后无法恢复。</p>
          <div className="row">
            <button className="btn" onClick={() => setConfirm(false)} disabled={busy}>取消</button>
            <button className="btn error" disabled={busy} onClick={discard}>确认删除</button>
          </div>
        </> : <>
          <div className="row wrap">
            <button className="btn" onClick={edit}><Pencil />编辑</button>
            {!!cardTopics(card).length && <button className="btn" onClick={practice}>同考点练习<ArrowRight /></button>}
            <button className="quiet error ml" onClick={() => setConfirm(true)}><Trash2 />删除</button>
          </div>
          <div className="row spread wrap">
            <strong className="row"><History size={17} />最近自评</strong><small>{timing(card, today)}</small>
          </div>
          {rows && (rows.length ? <div className="card-log">
            {rows.map(({ at, rating, days }, i) =>
              <div key={i}>
                <small>{studyDate.format(at)}</small><b data-rating={rating}>{ratings[rating]}</b>
                <small>{days ? days + ' 天后' : wait(0)}</small>
              </div>)}
          </div> : <small className="muted">查看答案后选择回忆结果，这里会显示最近 20 次自评。</small>)}
        </>}
        {error && <span role="alert" className="error">{error}</span>}
      </div>
    </Modal>
  )
}

function byReview(a, b) {
  return Number(b.due) - Number(a.due) || Number(!a.lastDay) - Number(!b.lastDay) ||
    (a.dueDate || '').localeCompare(b.dueDate || '') || a.lastAt - b.lastAt
}

const topicId = name => name.normalize('NFKC')

function availableScope(cards, scope) {
  if (!scope.subject) return scope
  const current = cards.filter(c => c.subject === scope.subject)
  if (!current.length) return { subject: '', topics: [] }
  const available = new Set(current.flatMap(cardTopics).map(topicId))
  return { subject: scope.subject, topics: scope.topics.filter(t => available.has(topicId(t))) }
}

function scopedCards(cards, { subject, topics }) {
  const selected = new Set(topics.map(topicId))
  return cards.filter(card => (!subject || card.subject === subject) &&
    (!selected.size || cardTopics(card).some(name => selected.has(topicId(name)))))
}

function TopicFilter({ cards, initial, apply, close }) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState(initial)
  const options = useMemo(() => {
    const choices = new Map()
    for (const card of cards) {
      if (initial.subject && card.subject !== initial.subject) continue
      for (const topic of cardTopics(card)) {
        const key = JSON.stringify([card.subject, topicId(topic)])
        if (!choices.has(key)) choices.set(key, { key, subject: card.subject, topic, count: 0 })
        choices.get(key).count++
      }
    }
    return [...choices.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.topic.localeCompare(b.topic))
  }, [cards, initial.subject])
  const term = normalize(query.trim())
  const matches = options.filter(item => normalize(item.subject + ' ' + item.topic).includes(term))
  const selected = new Set(scope.topics.map(topicId))
  function toggle(subject, topic, checked) {
    const topics = checked ? [...scope.topics, topic] : scope.topics.filter(t => topicId(t) !== topicId(topic))
    setScope({ subject: topics.length ? subject : initial.subject, topics })
  }
  return (
    <Modal title="筛选知识点" onClose={close}>
      <div className="stack ref-picker">
        <input type="search" aria-label="搜索卡片知识点" placeholder="搜索学科或知识点"
          value={query} onChange={e => setQuery(e.target.value)} />
        <small>可多选同一学科的知识点。卡片命中任一知识点即可，每轮只出现一次。</small>
        <div className="ref-list">
          {matches.map(({ key, subject, topic, count }) => (
            <label className="row" key={key}>
              <input type="checkbox" checked={scope.subject === subject && selected.has(topicId(topic))}
                disabled={!!scope.subject && subject !== scope.subject}
                onChange={e => toggle(subject, topic, e.target.checked)} />
              <span>{topic}<small>{subject} · {count} 张</small></span>
            </label>
          ))}
          {!matches.length && <p className="muted">没有匹配的知识点。</p>}
        </div>
        <div className="row wrap">
          <small role="status">已选 {selected.size} 个 · {scopedCards(cards, scope).length} 张卡片</small>
          {!!selected.size && <button className="link" onClick={() => setScope({ subject: initial.subject, topics: [] })}>清空</button>}
          <button className="btn primary ml" onClick={() => apply(scope)}>确定</button>
        </div>
      </div>
    </Modal>
  )
}

function Library({ data, visit, scope, setScope, navigate, start, manage }) {
  const [query, setQuery] = useState(visit.query || '')
  const [filter, setFilter] = useState(visit.filter || '')
  const [limit, setLimit] = useState(visit.limit || 40)
  useEffect(() => {
    Object.assign(visit, { scope, query, filter, limit })
  }, [visit, scope, query, filter, limit])
  const [picking, setPicking] = useState(false)
  const { subject, topics } = scope
  const subjects = [...new Set(data.cards.map(c => c.subject))].sort()
  const cards = useMemo(() => scopedCards(data.cards, scope), [data.cards, scope])
  const recent = data.recent.filter(row => !subject || row.subject === subject)
  const due = cards.filter(c => c.due)
  const fresh = due.filter(c => !c.lastDay).length
  const upcoming = cards[due.length]
  const words = normalize(query.trim()).split(/\s+/)
  const results = cards.filter(c => {
    if (filter === 'due' && !c.due || filter === 'new' && c.lastDay || filter === 'later' && c.due) return false
    if (!words[0]) return true
    const value = normalize([c.front, c.back, label(c)].join(' '))
    return words.every(word => value.includes(word))
  })
  return (
    <>
      <div className="row wrap card-scope">
        <select aria-label="卡片学科" value={subject} onChange={e => setScope({ subject: e.target.value, topics: [] })}>
          <option value="">全部学科</option>
          {subjects.map(s => <option key={s}>{s}</option>)}
        </select>
        {cards.some(c => cardTopics(c).length) && <button className="link" aria-haspopup="dialog" onClick={() => setPicking(true)}>
          <ListFilter />筛选知识点{topics.length > 0 && ' · ' + topics.length}
        </button>}
        <small className="ml">仅自己可见 · {cards.length} 张</small>
        {!!topics.length && <div className="ref-tags">
          {topics.map(name => <button key={name} aria-label={'移除知识点 ' + name}
            onClick={() => setScope({ subject, topics: topics.filter(t => t !== name) })}>
            <span>{name}</span><X size={14} />
          </button>)}
          {topics.length > 1 && <button onClick={() => setScope({ subject, topics: [] })}>清空</button>}
        </div>}
      </div>
      {picking && <TopicFilter cards={data.cards} initial={scope} close={() => setPicking(false)}
        apply={next => { setScope(availableScope(data.cards, next)); setPicking(false) }} />}
      <section className="card-today">
        <div>
          <div className="row wrap">
            <h2>今日回忆</h2>
            <small>到期 {due.length - fresh} · 新卡 {fresh}</small>
          </div>
          {due.length ? <button className="btn primary" onClick={() => start(due)}>
            开始回忆 · {due.length} 张<ArrowRight />
          </button> : <div className="row wrap">
            <strong className="row mastered"><CheckCircle2 size={18} />当前已完成</strong>
            {upcoming && <small>下次 {timing(upcoming, data.today)}</small>}
          </div>}
        </div>
        <div>
          <div className="row spread wrap">
            <h2>近 7 天</h2>
            <button className="link" onClick={() => navigate('trends')}><ChartNoAxesCombined />趋势与周报<ChevronRight /></button>
          </div>
          {recent.length ? <>
            <Results rows={recent} />
            <small>{topics.length > 0 && '本学科全部卡片 · '}每张卡每天只计首次自评</small>
          </> : <small>先回忆，再看答案。完成自评后就能看到记录。</small>}
        </div>
      </section>
      <section className="stack card-library">
        <div className="row spread wrap">
          <h2>我的卡片 · {results.length}</h2>
          {!!results.length && <button className="link" onClick={() => start(results, true)}>自由回忆<ChevronRight /></button>}
        </div>
        <div className="card-filters">
          <input type="search" aria-label="搜索卡片" placeholder="搜索知识点、卡面或答案"
            value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="复习状态" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">全部状态</option>
            <option value="due">待回忆</option>
            <option value="new">新卡</option>
            <option value="later">未到期</option>
          </select>
        </div>
        {results.length ? <div className="card-rows">
          {results.slice(0, limit).map(c =>
            <div key={c.id}>
              <button className="card-open" aria-label={summary(c) + ' · ' + label(c) + ' · ' + timing(c, data.today)}
                onClick={() => start([c], !c.due)}>
                <span>
                  <span className="card-snippet" inert>
                    <CardPrompt card={{ ...c, front: summary(c) }} />
                  </span>
                  <small>{label(c)}</small>
                </span>
                <span className={c.due ? c.lastDay ? 'review' : 'blue' : 'muted'}>
                  {timing(c, data.today)}
                  {c.rating && <small>上次{ratings[c.rating]}</small>}
                </span>
              </button>
              <button className="iconBtn" aria-label={'卡片详情 · ' + summary(c).slice(0, 80)} title="自评记录、编辑或删除"
                onClick={() => manage(c)}><MoreHorizontal /></button>
            </div>)}
          {results.length > limit && <button className="link" onClick={() => setLimit(limit + 40)}>显示更多卡片</button>}
        </div> : <p className="muted">没有符合筛选条件的卡片。</p>}
      </section>
    </>
  )
}

export default function MemoryCards({ spaceId, visit, navigate, openSetup, startRecall, ready, configureAI, notify }) {
  const path = '/cards/' + spaceId
  const [data, setData] = useState()
  const [scope, setScope] = useState(visit.scope || { subject: '', topics: [] })
  const { subject, topics } = scope
  const initial = { subject, ...cardTopicFields(topics) }
  const [error, setError] = useState('')
  const [session, setSession] = useState()
  const [editor, setEditor] = useState()
  const [generator, setGenerator] = useState(false)
  const [details, setDetails] = useState()
  const serial = useRef(0)
  const autoStart = useRef(startRecall)
  async function reload() {
    const request = ++serial.current
    setError('')
    try {
      const result = await api(path + '/list', { timeZone: timeZone() })
      if (request !== serial.current) return
      result.cards.sort(byReview)
      if (autoStart.current) {
        const scope = Array.isArray(autoStart.current) && new Set(autoStart.current)
        autoStart.current = false
        const queue = result.cards.filter(c => c.due && (!scope || scope.has(c.id)))
        if (queue.length) setSession({ queue })
      }
      setScope(current => availableScope(result.cards, current))
      setData(result)
    } catch (e) {
      if (request === serial.current) setError(e.message)
    }
  }
  useEffect(() => { reload() }, [path])
  useEffect(() => {
    if (!data || session || editor || details || generator) return
    const date = new Date().toDateString()
    const dayChange = () => { if (date !== new Date().toDateString()) reload() }
    const resume = () => { if (!document.hidden) reload() }
    const retries = data.cards.filter(c => !c.due && c.retryAt)
    const delay = retries.reduce((ms, c) => Math.min(ms, c.retryAt - data.now), Infinity)
    const timer = retries.length && setTimeout(reload, delay + 100)
    const dayTimer = setInterval(dayChange, 30000)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(dayTimer)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [data, session, editor, details, generator])
  function close() {
    setDetails(null)
    setSession(null)
    setEditor(null)
    setGenerator(false)
    reload()
  }
  async function save(card) {
    if (editor.id) await api(path + '/' + editor.id, { card, revision: editor.revision }, 'PUT')
    else await api(path, { card })
    if (subject && subject !== card.subject) setScope({ subject: card.subject, topics: [] })
    close()
  }
  async function remove() {
    await api(path + '/' + details.id, { revision: details.revision }, 'DELETE')
    close()
  }
  function practice() {
    setDetails(null)
    const topics = cardTopics(details)
    openSetup({ subject: details.subject, count: 3, ...(topics.length > 1 ? { topic: '', topics } : { topic: topics[0] }) })
  }
  return (
    <div className="memory-cards stack">
      <div className="row spread wrap">
        <h1>记忆卡片</h1>
        <div className="row">
          <button className="btn" aria-haspopup="dialog" onClick={() => setGenerator(true)}><Sparkles />AI 制卡</button>
          <button className="btn primary" onClick={() => setEditor(initial)}><Plus />新建卡片</button>
        </div>
      </div>
      {error ? <div role="alert" className="row wrap">
        <span className="error">{error}</span>
        <button className="link" onClick={reload}><RefreshCw />重新加载</button>
      </div> : !data ? <p className="muted" role="status">正在读取卡片…</p> : null}
      {data && (data.cards.length ?
        <Library {...{ data, visit, scope, setScope, navigate }} start={(queue, free = false) => setSession({ queue, free })}
          manage={setDetails} /> :
        <section className="card-empty stack">
          <Layers className="blue" size={34} />
          <h2>从一个问题开始</h2>
          <p>把单词、公式或实验现象做成卡片。先默想、键入或手写，再翻开答案核对。每次自评后，系统会安排下次回忆。</p>
          <p>也可以在知识库或练习批改页点「制成记忆卡」。卡片仅自己可见。</p>
          <button className="link" onClick={() => navigate('library')}>去知识库选资料<ArrowRight /></button>
        </section>)}
      {editor && <CardEditor {...{ spaceId, ready }} suggestions={data?.cards} initial={editor} onSave={save} onClose={close} />}
      {generator && <CardGenerator {...{ spaceId, ready, configureAI, initial }} suggestions={data?.cards}
        onClose={close} onSaved={message => { close(); notify(message) }} />}
      {session && <RecallSession {...session} path={path} onClose={close} />}
      {details && <ManageCard {...{ path, remove, close, practice }} card={details} today={data.today}
        edit={() => { setDetails(null); setEditor(details) }} />}
    </div>
  )
}
