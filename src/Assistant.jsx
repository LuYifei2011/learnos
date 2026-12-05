import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChartNoAxesCombined,
  FileScan,
  History,
  LockKeyhole,
  MessagesSquare,
  PenLine,
  Plus,
  Trash2,
} from 'lucide-react'
import { api, requestId } from './api'
import { Modal, sourceLabels } from './ui'
import { Attachments, useAttachments } from './Attachments'
import { useMaterialRefs } from './MaterialRefs'
import { Preview } from './Library'
import { Rich } from './Rich'
import { Exam } from './Exam'
import './assistant.css'

const scopes = { all: '全站学习概况', space: '本空间概况', none: '不附学习记录' }

function Sources({ items, open, label }) {
  if (!items?.length) return null
  return (
    <div className="ref-tags">
      {label && <small className="muted">{label}</small>}
      {items.map(({ id, title }) => (
        <button key={id} title={title} onClick={() => open(id)}>
          <BookOpen size={14} />
          <span>{title}</span>
        </button>
      ))}
    </div>
  )
}

function Retrieval({ retrieval, open }) {
  if (!retrieval) return null
  const { queries, sources, expanded } = retrieval
  if (!queries.length && !sources.length)
    return <div className="search-trace muted">当前空间未检索到匹配资料。</div>
  return (
    <details className="search-trace">
      <summary>
        检索经过 · {sources.length ? sources.length + ' 份资料' : '无匹配资料'}
        {expanded && ' · 已补查'}
      </summary>
      {!!queries.length && (
        <div className="search-query">
          <span className="muted">补查词</span>
          <span>{queries.join('、')}</span>
        </div>
      )}
      <Sources label="提供给 AI" items={sources} open={open} />
    </details>
  )
}

function PracticeCard({ config, openSetup }) {
  const title = [config.subject, config.topic].filter(Boolean).join(' · ') || '综合练习'
  const details = [
    sourceLabels[config.source],
    config.worksheet && '深入规划',
    (config.adaptive ? '自动 · 最多 ' : '') + config.count + ' 题',
    config.kind,
    config.level,
    config.target && config.target + ' 秒 / 题',
    config.materialIds?.length && config.materialIds.length + ' 份资料',
    config.attachments?.length && config.attachments.length + ' 个附件',
  ]
  return (
    <section className="practice-card" aria-label="建议练习">
      <div className="practice-card-meta">
        <PenLine size={19} />
        <div>
          <h3>{title}</h3>
          <small>{details.filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <p>{config.request}</p>
      <button className="btn primary" onClick={() => openSetup({ ...config, planning: config.worksheet })}>
        确认练习设置 <ArrowRight size={16} />
      </button>
    </section>
  )
}

function Turn({ pair, open, openSetup, children }) {
  return (
    <article className="message-pair" data-request={pair.requestId}>
      <div className="message">
        {pair.message}
        <div className="turn-sources">
          <Attachments attachments={pair.attachments} />
          <Sources items={pair.materials} open={open} />
        </div>
      </div>
      {pair.reply ? (
        <>
          <Retrieval retrieval={pair.retrieval} open={open} />
          <Rich text={pair.reply} />
          <Sources label="AI 引用" items={pair.citations} open={open} />
          {pair.practice && <PracticeCard config={pair.practice} openSetup={openSetup} />}
          {children}
        </>
      ) : (
        <small role="status" className="muted">
          {pair.exam ? '正在辨认题目和作答…' : '正在思考…'}
        </small>
      )}
    </article>
  )
}

export function Assistant({ space, materials, reference, provider, configureAI, openSetup, examTarget, showMap }) {
  const path = '/assistant/' + space.id
  const [threads, setThreads] = useState([])
  const [thread, setThread] = useState()
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState()
  const [message, setMessage] = useState('')
  const [scope, setScope] = useState(reference ? 'none' : 'all')
  const [search, setSearch] = useState(false)
  const [preview, setPreview] = useState()
  const [history, setHistory] = useState(false)
  const [deleting, setDeleting] = useState()
  const [error, setError] = useState('')
  const [analyzing, setAnalyzing] = useState(!!examTarget?.new)
  const target = useRef(examTarget?.requestId)
  const input = useRef()
  const conversation = useRef()
  const attempt = useRef()
  const busy = loading || !!pending
  const files = useAttachments([], busy)
  const refs = useMaterialRefs(materials, reference ? [reference] : [], search, setSearch)
  const empty = !thread && !pending
  const canSend = !busy && !files.uploading && (message.trim() || files.attachments.length || refs.ids.length)

  useEffect(() => {
    api(path)
      .then(async list => {
        setThreads(list)
        if (examTarget?.threadId) await choose(examTarget.threadId)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [path])
  useLayoutEffect(() => {
    const turns = conversation.current
    if (!turns) return
    const selected = target.current && [...turns.children].find(t => t.dataset.request === target.current)
    target.current = null
    const initial = selected?.querySelector('.exam-result') || turns.lastElementChild
    initial?.scrollIntoView({ block: 'start' })
  }, [thread?.id, thread?.pairs.length, pending])

  function open(id) {
    const item = materials.find((m) => m.id === id)
    if (!item) return setError('这份资料已移除')
    setPreview(item)
  }
  function clearDraft() {
    setMessage('')
    files.setAttachments([])
    refs.setIds([])
    attempt.current = null
  }
  async function choose(id) {
    setHistory(false)
    if (id && id === thread?.id) return
    setError('')
    setLoading(true)
    try {
      const detail = id ? await api(path + '/' + id) : null
      const previous = detail?.pairs.at(-1)
      setThread(detail)
      setAnalyzing(false)
      setScope(previous?.exam ? 'space' : previous?.scope || scope)
      setSearch(false)
      clearDraft()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  async function remove() {
    setLoading(true)
    try {
      await api(path + '/' + deleting.id, undefined, 'DELETE')
      setThreads((list) => list.filter((t) => t.id !== deleting.id))
      if (thread?.id === deleting.id) await choose()
    } catch (e) {
      setHistory(false)
      setError(e.message)
    } finally {
      setLoading(false)
      setDeleting(null)
    }
  }
  async function ask(e) {
    e?.preventDefault()
    if (!canSend) return
    if (!provider.ready) return configureAI()
    const body = {
      id: thread?.id,
      message: message.trim(),
      attachments: files.attachments,
      scope: analyzing ? 'none' : scope,
      exam: analyzing,
      search,
      materialIds: refs.ids,
    }
    const key = JSON.stringify(body)
    if (attempt.current?.key !== key) attempt.current = { key, id: requestId() }
    setPending({ ...body, materials: refs.selected })
    setError('')
    try {
      const detail = await api(path, { ...body, requestId: attempt.current.id })
      setThread(detail)
      if (detail.pairs.at(-1)?.exam) {
        setAnalyzing(false)
        setScope('space')
      }
      setThreads((list) => [{ id: detail.id, title: detail.title }, ...list.filter((t) => t.id !== detail.id)])
      clearDraft()
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(null)
    }
  }
  function preset(mode, text) {
    setAnalyzing(false)
    setScope(mode)
    if (mode === 'none') setSearch(false)
    setMessage(text)
    input.current?.focus()
  }

  function recorded(requestId, exam) {
    setThread(prev => ({ ...prev, pairs: prev.pairs.map(p => (p.requestId === requestId ? { ...p, exam } : p)) }))
  }

  const list = (
    <div className="thread-list" inert={busy || files.uploading}>
      <button className="btn new-thread" onClick={() => choose()}>
        <Plus size={17} />
        新对话
      </button>
      <small className="thread-label">最近对话</small>
      <div className="thread-scroll">
        {!threads.length && <small className="muted">{loading ? '正在加载…' : '还没有对话'}</small>}
        {threads.map((t) => (
          <div key={t.id} className={'thread-entry' + (thread?.id === t.id ? ' active' : '')}>
            <button title={t.title} aria-current={thread?.id === t.id} onClick={() => choose(t.id)}>
              {t.title}
            </button>
            <button className="iconBtn" aria-label={'删除对话 ' + t.title} onClick={() => setDeleting(t)}>
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
      <small className="muted thread-private">
        <LockKeyhole size={14} />
        本空间的对话仅自己可见
      </small>
    </div>
  )

  return (
    <section className="assistant-page" aria-label="AI 助手">
      <aside>{list}</aside>
      <div className="assistant-main">
        <header className="assistant-head">
          <button className="iconBtn" aria-label="最近对话" onClick={() => setHistory(true)}>
            <History />
          </button>
          <strong>{thread?.title || '新对话'}</strong>
          <button
            className={'ml ref-button' + (analyzing ? ' active' : '')}
            aria-pressed={analyzing}
            disabled={busy}
            onClick={() => { setAnalyzing(!analyzing); input.current?.focus() }}
          >
            <FileScan size={17} />
            分析考卷
          </button>
          <button
            className="iconBtn"
            disabled={busy || files.uploading}
            aria-label="新对话"
            onClick={() => choose()}
          >
            <Plus />
          </button>
        </header>
        <div className={'assistant-content' + (empty ? ' empty-chat' : '')}>
          {empty ? (
            <div className="assistant-intro">
              <img src="/mark.svg" alt="" />
              <h1>{analyzing ? '核对试卷与作答' : '今天想学什么？'}</h1>
            </div>
          ) : (
            <div className="assistant-scroll">
              <div className="assistant-turns" ref={conversation}>
                {thread?.pairs.map((pair) => (
                  <Turn key={pair.requestId} {...{ pair, open, openSetup }}>
                    {pair.exam && (
                      <Exam {...{pair, materials, busy, showMap, openSetup}} threadId={thread.id}
                        path={path + '/' + thread.id + '/exam'}
                        finish={exam => recorded(pair.requestId, exam)} />
                    )}
                  </Turn>
                ))}
                {pending && <Turn pair={pending} open={open} />}
              </div>
            </div>
          )}
          <div className="assistant-input">
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {analyzing && <p className="muted exam-hint">上传试卷与作答照片或文本，遮住姓名、考号等信息。确认后才会记入个人学习地图。</p>}
            <form
              className="composer"
              onSubmit={ask}
              onDrop={files.onDrop}
              onPaste={files.onPaste}
              onDragOver={(e) => e.preventDefault()}
            >
              {!pending && (
                <div className="assistant-files">
                  {files.previews}
                  {refs.tags}
                </div>
              )}
              <textarea
                ref={input}
                aria-label="输入问题"
                rows={empty ? 3 : 2}
                maxLength={8000}
                placeholder={analyzing ? '可注明考试范围、未学内容或粘贴题目与作答…' : scope === 'none' ? '输入问题，或粘贴一张图片…' : '问问题、分析学习情况或安排练习…'}
                value={pending ? '' : message}
                disabled={busy}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault()
                    if (!e.repeat) ask()
                  }
                }}
              />
              <div className="assistant-tools" inert={busy}>
                {files.picker}
                {refs.picker}
                <select
                  aria-label="附带学习记录"
                  title="附带本人的练习统计、近期作答和学习地图摘要，包含已确认的考卷依据"
                  value={analyzing ? 'none' : scope}
                  disabled={analyzing}
                  onChange={(e) => setScope(e.target.value)}
                >
                  {Object.entries(scopes).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                {provider.ready ? (
                  <button disabled={!canSend} className="send" aria-label="发送问题">
                    <ArrowUp />
                  </button>
                ) : (
                  <button type="button" className="btn primary" onClick={configureAI}>
                    连接 AI
                  </button>
                )}
              </div>
            </form>
            {empty && !analyzing && (
              <div className="assistant-actions" inert={busy}>
                <button onClick={() => preset('all', '分析我最近的学习情况，哪些知识点最值得复习？')}>
                  <ChartNoAxesCombined />
                  分析学习情况
                </button>
                <button onClick={() => preset('all', '根据我最近的薄弱点，安排一组 5 题的练习。')}>
                  <PenLine />
                  安排练习
                </button>
                <button onClick={() => preset('none', message)}>
                  <MessagesSquare />
                  普通问答
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      {history && (
        <Modal title="对话记录" onClose={() => setHistory(false)}>
          {list}
        </Modal>
      )}
      {deleting && (
        <Modal title="删除对话" onClose={() => setDeleting(null)}>
          <div className="stack">
            <p>删除“{deleting.title}”及其中的问答？本对话的考卷记录也会从学习地图移除。已开始的练习会保留。</p>
            <div className="row">
              <button className="btn" onClick={() => setDeleting(null)}>
                取消
              </button>
              <button className="btn" disabled={loading} onClick={remove}>
                删除对话
              </button>
            </div>
          </div>
        </Modal>
      )}
      {preview && <Preview item={preview} onClose={() => setPreview(null)} />}
    </section>
  )
}
