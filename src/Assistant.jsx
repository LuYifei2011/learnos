import { AIActivity } from './AIActivity'
import { useLayoutEffect, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChartNoAxesCombined,
  FileScan,
  History,
  ListTree,
  LockKeyhole,
  PenLine,
  PencilLine,
  Plus,
  Trash2,
} from 'lucide-react'
import { api, requestId } from './api'
import { DiscardChanges, Modal, sourceLabels, sessionName } from './ui'
import { Attachments, useAttachments } from './Attachments'
import { SketchAttachment } from './SketchAttachment'
import { useMaterialRefs } from './MaterialRefs'
import { Preview } from './Library'
import { Rich } from './Rich'
import { Exam } from './Exam'
import { Organization, OrganizationScope } from './Organization'
import { StudyResults, ProgressResult } from './AssistantResults'
import './assistant.css'

const scopes = { none: '不附学习记录', space: '本空间记录', all: '所有空间记录' }
const lookupLabels = { study: '正在查询学习记录', search: '正在查找知识库资料' }
const suggestions = [
  [ChartNoAxesCombined, '安排复习', '看看我现在最值得复习的知识点。', true],
  [History, '查最近错题', '列出我最近做错的题，方便我回看。', true],
  [PenLine, '安排练习', '帮我安排一组 5 题的练习。'],
  [ListTree, '更新学习进度', '我想把还没学到的章节标出来。'],
]

function SendScope({ scope, analyzing, organizing, search, count, followup }) {
  return (
    <details className="send-scope">
      <summary>发送给 OpenAI 的内容</summary>
      <div>
        <p>本次提问和添加的附件。</p>
        {scope === 'none' ? <p>不附学习记录摘要。</p> : (
          <p>附上你在{scope === 'all' ? '所有可访问空间' : '当前空间'}的学习摘要。助手可按问题查找你的错题、待复习知识点、未完成练习和已确认考卷，并参考匹配记录。</p>
        )}
        {!!count && <p>你指定的 {count} 份完整资料和图片。</p>}
        {organizing ? (
          <p>{!count && '自动选取本空间最多 24 份资料摘要。'}还会参考同学科的知识点名称。</p>
        ) : search && <p>从当前空间检索到的相关资料与图片。</p>}
        {!analyzing && !organizing && <p>学习进度指令会在 LearnOS 内匹配当前空间的教材、章节和知识点，确认后更新个人学习地图。</p>}
        {followup && !analyzing && (
          <p>近期{organizing && '整理'}对话，可能含先前引用的资料和附件。用过范围外学习记录的问答会被排除。</p>
        )}
      </div>
    </details>
  )
}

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
  const title = sessionName({ config })
  const details = [
    sourceLabels[config.source],
    config.mix === 'smart' && '智能综合',
    config.worksheet && '深入规划',
    config.count == null ? '题量自动' : (config.adaptive ? '自动 · 最多 ' : '') + config.count + ' 题',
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

// Batch Markdown/KaTeX updates in just the pending turn, even for long histories.
function createPreview() {
  let snapshot = {}, notify, timer
  return {
    read: () => snapshot,
    subscribe(listener) {
      notify = listener
      return () => {
        notify = null
        clearTimeout(timer)
        timer = null
      }
    },
    update(value) {
      snapshot = value
      if (notify) timer ??= setTimeout(() => {
        timer = null
        notify()
      }, 50)
    },
  }
}

function PendingTurn({ pair, open, tracking, conversation }) {
  const { reply, lookup } = useSyncExternalStore(pair.preview.subscribe, pair.preview.read)
  useLayoutEffect(() => {
    const scroll = conversation.current?.parentElement
    tracking.current.streamed = Boolean(reply)
    if (reply && scroll && tracking.current.follow) scroll.scrollTop = scroll.scrollHeight
  }, [reply, conversation, tracking])
  return <Turn pair={{ ...pair, reply, lookup }} open={open} />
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
          {pair.organizationScope && (
            <small className="muted">本轮参考 {pair.organizationScope.considered} / {pair.organizationScope.total} 份{pair.materials.length ? '指定资料' : '空间资料摘要'}</small>
          )}
          <Rich text={pair.reply} />
          {pair.preview && <small role="status"><AIActivity>正在生成</AIActivity></small>}
          <Sources label="AI 引用" items={pair.citations} open={open} />
          {pair.practice && <PracticeCard config={pair.practice} openSetup={openSetup} />}
          {children}
        </>
      ) : (
        <small role="status">
          <AIActivity>{lookupLabels[pair.lookup] || (pair.exam ? '正在辨认题目和作答' : pair.organize ? '正在核对资料和知识点' : '正在思考')}</AIActivity>
        </small>
      )}
    </article>
  )
}

export function Assistant({ space, visit, materials, setMaterials, reference, provider, configureAI, openSetup, openStudyItem, examTarget, showMap }) {
  const path = '/assistant/' + space.id
  const [threads, setThreads] = useState([])
  const [thread, setThread] = useState()
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState()
  const [applying, setApplying] = useState(false)
  const [draft, setDraft] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [scope, setScope] = useState('none')
  const [search, setSearch] = useState(false)
  const [preview, setPreview] = useState()
  const [sketching, setSketching] = useState(false)
  const [history, setHistory] = useState(false)
  const [deleting, setDeleting] = useState()
  const [switching, setSwitching] = useState()
  const [error, setError] = useState('')
  const [mode, setMode] = useState(examTarget?.new ? 'exam' : visit.mode || '')
  const writable = space.role !== 'viewer'
  const analyzing = mode === 'exam'
  const organizing = mode === 'organize' && writable
  const target = useRef()
  const input = useRef()
  const conversation = useRef()
  const tracking = useRef()
  const restoreScroll = useRef(visit.scrollTop)
  const attempt = useRef()
  const busy = loading || !!pending || applying
  const files = useAttachments([], busy)
  const refs = useMaterialRefs(materials, reference ? [reference] : [],
    organizing ? undefined : search, organizing ? undefined : setSearch)
  const empty = !thread && !pending
  const recordScope = analyzing || organizing ? 'none' : scope
  const message = draft || (analyzing || organizing ? '' : suggestion)
  const needsContext = !analyzing && !organizing && scope === 'none' &&
    suggestions.some(([, , text, records]) => records && text === suggestion) &&
    !files.attachments.length && !refs.ids.length
  const canSend = !busy && !files.uploading && !needsContext &&
    (organizing ? materials.length : message.trim() || files.attachments.length || refs.ids.length)

  useEffect(() => {
    api(path)
      .then(async list => {
        setThreads(list)
        if (examTarget?.threadId) await choose(examTarget.threadId, examTarget.requestId)
        else if (visit.threadId && list.some(t => t.id === visit.threadId)) await choose(visit.threadId)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [path])
  useEffect(() => {
    if (!loading) Object.assign(visit, { threadId: thread?.id, mode })
  }, [visit, thread?.id, mode, loading])
  useLayoutEffect(() => {
    const turns = conversation.current
    const completed = !pending && tracking.current
    if (completed) tracking.current = null
    if (!turns) return
    if (completed && !completed.follow) return
    if (completed?.streamed) {
      // Keep the end of the answer visible above newly inserted, potentially tall cards.
      const scroll = turns.parentElement
      const answer = turns.lastElementChild?.querySelector(':scope > .rich')
      if (answer) scroll.scrollTop += Math.max(0, answer.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom + 48)
      return
    }
    if (restoreScroll.current != null && thread?.id === visit.threadId) {
      turns.parentElement.scrollTop = restoreScroll.current
      restoreScroll.current = null
      return
    }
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
    setDraft('')
    setSuggestion('')
    files.setAttachments([])
    refs.setIds([])
    attempt.current = null
  }
  function switchThread(id, requestId) {
    if ((!id || id !== thread?.id) && (draft.trim() || files.attachments.length || refs.ids.length)) {
      setHistory(false)
      setSwitching({ id, requestId })
    } else choose(id, requestId)
  }
  async function choose(id, requestId) {
    setHistory(false)
    if (id && id === thread?.id) {
      if (requestId) {
        const turn = [...conversation.current.children].find(t => t.dataset.request === requestId)
        if (!thread.pairs.some(p => p.requestId === requestId && p.exam?.confirmed))
          return setError('这份考卷已撤回或删除。')
        turn?.querySelector('.exam-result')?.scrollIntoView({ block: 'center' })
      }
      return
    }
    setError('')
    setLoading(true)
    try {
      const detail = id ? await api(path + '/' + id) : null
      if (requestId && !detail?.pairs.some(p => p.requestId === requestId && p.exam?.confirmed))
        throw new Error('这份考卷已撤回或删除。')
      if (requestId) target.current = requestId
      const previous = detail?.pairs.at(-1)
      setThread(detail)
      setMode(previous?.organize ? 'organize' : '')
      setScope('none')
      setSearch(false)
      clearDraft()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  function openRecord(item) {
    if (item.spaceId === space.id && item.target.kind === 'exam') {
      switchThread(item.target.threadId, item.target.requestId)
    } else if (draft.trim() || files.attachments.length || refs.ids.length) {
      setSwitching({ item })
    } else openStudyItem(item)
  }
  async function applyProgress(pair) {
    setApplying(true)
    setError('')
    try {
      const progress = await api(path + '/' + thread.id + '/progress', { requestId: pair.requestId }, 'PUT')
      updatePair(pair.requestId, { progress })
    } catch (e) {
      setError(e.message)
    } finally {
      setApplying(false)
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
  async function openSketch() {
    const sketch = window.webkit?.messageHandlers?.learnOSSketch
    if (!sketch) return setSketching(true)
    try {
      const png = await sketch.postMessage({ dark: document.documentElement.dataset.theme === 'dark' })
      if (!png) return
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
      files.upload([new File([bytes], '速绘.png', { type: 'image/png' })])
    } catch (e) {
      setError(e.message || '速绘失败，请重试。')
    }
  }

  async function ask(e) {
    e?.preventDefault()
    if (!canSend) return
    if (!provider.ready) return configureAI()
    const body = {
      id: thread?.id,
      message: message.trim() || (organizing ? '检查这批资料的知识点关联和标签，只建议有依据的修改。' : ''),
      attachments: files.attachments,
      scope: recordScope,
      exam: analyzing,
      organize: organizing,
      search: search && !organizing,
      materialIds: refs.ids,
    }
    const key = JSON.stringify(body)
    if (attempt.current?.key !== key) attempt.current = { key, id: requestId() }
    tracking.current = { follow: true }
    restoreScroll.current = null
    const preview = createPreview()
    setPending({ ...body, materials: refs.selected, preview })
    setError('')
    try {
      const detail = await api(path, { ...body, requestId: attempt.current.id }, 'POST', preview.update)
      setThread(detail)
      if (detail.pairs.at(-1)?.exam) {
        setMode('')
        setScope('none')
      }
      setThreads((list) => [{ id: detail.id, title: detail.title }, ...list.filter((t) => t.id !== detail.id)])
      clearDraft()
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(null)
    }
  }
  function updatePair(requestId, values) {
    setThread(prev => ({ ...prev, pairs: prev.pairs.map(p => (p.requestId === requestId ? { ...p, ...values } : p)) }))
  }

  async function refreshOrganization() {
    const [bank, detail] = await Promise.all([api('/spaces/' + space.id + '/materials'), api(path + '/' + thread.id)])
    if (!input.current) return
    setMaterials(bank)
    setThread(detail)
  }

  const list = (
    <div className="thread-list" inert={busy || files.uploading}>
      <button className="btn new-thread" onClick={() => switchThread()}>
        <Plus size={17} />
        新对话
      </button>
      <small className="thread-label">最近对话</small>
      <div className="thread-scroll">
        {!threads.length && <small className="muted">{loading ? '正在加载…' : '还没有对话'}</small>}
        {threads.map((t) => (
          <div key={t.id} className={'thread-entry' + (thread?.id === t.id ? ' active' : '')}>
            <button title={t.title} aria-current={thread?.id === t.id} onClick={() => switchThread(t.id)}>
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
          {writable && (
            <button className={'ml ref-button' + (organizing ? ' active' : '')}
              aria-pressed={organizing} disabled={busy}
              onClick={() => { setMode(organizing ? '' : 'organize'); input.current?.focus() }}
            >
              <ListTree size={17} />整理知识库
            </button>
          )}
          <button
            className={'ref-button' + (writable ? '' : ' ml') + (analyzing ? ' active' : '')}
            aria-pressed={analyzing}
            disabled={busy}
            onClick={() => { setMode(analyzing ? '' : 'exam'); input.current?.focus() }}
          >
            <FileScan size={17} />
            分析考卷
          </button>
          <button
            className="iconBtn"
            disabled={busy || files.uploading}
            aria-label="新对话"
            onClick={() => switchThread()}
          >
            <Plus />
          </button>
        </header>
        <div className={'assistant-content' + (empty ? ' empty-chat' : '')}>
          {empty ? (
            <div className="assistant-intro">
              <h1>{analyzing ? '核对试卷与作答' : organizing ? '整理知识库' : '今天想学什么？'}</h1>
            </div>
          ) : (
            <div className="assistant-scroll" onScroll={e => {
              const { scrollTop, scrollHeight, clientHeight } = e.currentTarget
              visit.scrollTop = scrollTop
              if (tracking.current) tracking.current.follow = scrollHeight - clientHeight - scrollTop < 48
            }}>
              <div className="assistant-turns" ref={conversation}>
                {thread?.pairs.map((pair) => (
                  <Turn key={pair.requestId} {...{ pair, open, openSetup }}>
                    {pair.exam && (
                      <Exam spaceId={space.id} {...{pair, materials, busy, showMap, openSetup}} threadId={thread.id}
                        path={path + '/' + thread.id + '/exam'}
                        finish={exam => updatePair(pair.requestId, { exam })} />
                    )}
                    {[...(pair.priorStudies || []), ...(pair.study ? [pair.study] : [])].map((study, i) =>
                      <StudyResults key={i} study={study} busy={busy || files.uploading} open={openRecord} />)}
                    {pair.progress && <ProgressResult progress={pair.progress} busy={busy}
                      apply={() => applyProgress(pair)} />}
                    {pair.needsStudyScope && <button className="link" disabled={busy || !!draft.trim()}
                      onClick={() => {
                        setMode('')
                        setScope('space')
                        setSuggestion('')
                        setDraft(pair.message)
                        input.current?.focus()
                      }}>附带本空间记录重问</button>}
                    {pair.organization && (
                      <Organization {...{ pair, space, materials, busy, open }}
                        path={path + '/' + thread.id + '/organization'}
                        refresh={refreshOrganization}
                        update={({ organization, materials }) => {
                          if (!input.current) return
                          setMaterials(materials)
                          updatePair(pair.requestId, { organization })
                        }} />
                    )}
                    {pair.suggestOrganization && writable && (
                      <button className="link" disabled={busy}
                        onClick={() => {
                          setMode('organize')
                          setDraft(draft || pair.message)
                          input.current?.focus()
                        }}>进入整理知识库</button>
                    )}
                  </Turn>
                ))}
                {pending && <PendingTurn pair={pending} {...{ open, tracking, conversation }} />}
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
            {organizing && <OrganizationScope count={refs.ids.length} available={materials.length} />}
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
                placeholder={organizing ? '整理标签或知识点关联，留空则自动检查…' : analyzing ? '可注明考试范围、未学内容或粘贴题目与作答…' : '问问题、标记学到哪一章，或安排练习…'}
                value={pending ? '' : message}
                disabled={busy}
                onChange={(e) => {
                  setSuggestion('')
                  setDraft(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault()
                    if (!e.repeat) ask()
                  }
                }}
              />
              <div className="assistant-tools" inert={busy}>
                {files.picker}
                <button
                  type="button"
                  className="ref-button"
                  aria-label="添加速绘图片"
                  title={files.full ? '附件已满，请先移除一个附件' : '添加速绘图片'}
                  disabled={busy || files.uploading || files.full}
                  onClick={openSketch}
                >
                  <PencilLine size={17} />速绘
                </button>
                {refs.picker}
                {!organizing && !analyzing && <select
                  aria-label="附带学习记录"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  {Object.entries(scopes).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>}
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
            {needsContext && (
              <p className="scope-hint" role="status">请选择要参考的学习记录，或在问题里写下想复习的内容。</p>
            )}
            <SendScope scope={recordScope} {...{ analyzing, organizing, search }} count={refs.ids.length} followup={!!thread} />
            {empty && !analyzing && !organizing && !draft && (
              <div className="assistant-actions" inert={busy}>
                {suggestions.map(([Icon, label, text]) => (
                  <button key={label} aria-pressed={suggestion === text} onClick={() => {
                    setSuggestion(suggestion === text ? '' : text)
                    input.current?.focus()
                  }}>
                    <Icon />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {sketching && (
        <SketchAttachment close={() => setSketching(false)} attach={(file) => {
          files.upload([file])
          setSketching(false)
        }} />
      )}
      {history && (
        <Modal title="对话记录" onClose={() => setHistory(false)}>
          {list}
        </Modal>
      )}
      {switching && (
        <DiscardChanges cancel={() => setSwitching(null)} discard={() => {
          setSwitching(null)
          if (switching.item) openStudyItem(switching.item)
          else choose(switching.id, switching.requestId)
        }}>
          离开当前对话后，未发送的内容将会丢失。
        </DiscardChanges>
      )}
      {deleting && (
        <Modal title="删除对话" onClose={() => setDeleting(null)}>
          <div className="stack">
            <p>删除“{deleting.title}”及其中的问答？本对话的考卷记录也会从学习地图移除。已开始的练习会保留。</p>
            <p>已应用的知识库修改会保留，但将无法在此撤销。</p>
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
      {preview && <Preview item={preview} ready={provider.ready} onClose={() => setPreview(null)} />}
    </section>
  )
}
