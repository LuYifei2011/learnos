import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, CircleCheck, Layers, MessageCircleQuestion,
  PenLine, RefreshCw, Repeat2, Send,
} from 'lucide-react'
import { api } from './api'
import { EditorModal, Modal } from './ui'
import { useAIOverlay } from './AIOverlay'
import { Attachments, useAttachments } from './Attachments'
import { SketchAttachment } from './SketchAttachment'
import { useMaterialRefs } from './MaterialRefs'
import { CardGenerator } from './MakeCard'
import { PracticeSelection } from './PracticeSelection'
import { Rich } from './Rich'
import { Redox } from './Redox'
import { lessonLinks, lessonSteps, references, timeZone } from './lesson'
import './teacherBoard.css'

const verdicts = { correct: '回答正确', partial: '部分正确', wrong: '需要订正', unclear: '待核对' }
const sequence = Object.keys(lessonSteps)

function Teaching({ turn, material }) {
  return <>
    <Rich text={turn.text} />
    {turn.citations.map(({ title, quote, url, materialId }, i) => (
      <aside className="lesson-citation" key={i}>
        <button className="link" onClick={() => material(materialId)}><BookOpen />{title}<ChevronRight /></button>
        {quote && <Rich text={quote} />}
        {url && <Rich knowledge blocks={[{ type: 'image', url, alt: title }]} />}
      </aside>
    ))}
    {turn.example && <section className="lesson-example">
      <h3>例题示范</h3>
      <Rich text={turn.example} />
    </section>}
    {turn.reaction && <div className="lesson-reaction"><Redox reaction={turn.reaction} /></div>}
  </>
}

function Response({ input }) {
  return <>
    {input.text && <p className="lesson-response">{input.text}</p>}
    <Attachments attachments={input.attachments} />
  </>
}

function Composer({ asking, busy, send, error, close }) {
  const [text, setText] = useState('')
  const [sketch, setSketch] = useState(false)
  const files = useAttachments([], busy)
  const locked = busy || files.uploading
  const filled = !!(text.trim() || files.attachments.length)
  const content = (
    <div className="lesson-input stack">
      <textarea rows={3} maxLength={4000} autoFocus={!!asking} value={text} disabled={locked}
        aria-label={asking ? '我的追问' : '我的回答'}
        placeholder={asking ? '哪里不明白？也可以请老师换个例子。' : '写下答案和思路，或添加手写过程。'}
        onChange={e => setText(e.target.value)} />
      {files.previews}
      <div className="lesson-submit row wrap">
        <button className="btn" disabled={locked || !!files.attachments.length} onClick={() => setSketch(true)}>
          <PenLine />手写
        </button>
        {!asking && !filled && <button className="quiet" disabled={locked}
          onClick={() => send('answer', '还不会，请从基础讲起。')}>还不会</button>}
        <button className="btn primary ml" disabled={locked || !filled}
          onClick={() => send(asking ? 'ask' : 'answer', text, files.attachments)}>
          {asking ? <><Send />发送追问</> : <>提交回答<ArrowRight /></>}
        </button>
      </div>
      {error}
      {sketch && <SketchAttachment close={() => setSketch(false)} attach={file => {
        files.upload([file])
        setSketch(false)
      }} />}
    </div>
  )
  return asking ? (
    <EditorModal title="课堂追问" onClose={locked ? undefined : close} hasChanges={() => filled}>
      <div className="stack">
        <small className="muted">正在追问「{lessonSteps[asking]}」。追问会保留已填写的回答和上课进度。</small>
        {content}
      </div>
    </EditorModal>
  ) : content
}

function Readings({ lesson, spaceId, save, close, busy }) {
  const [library, setLibrary] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    api('/spaces/' + spaceId + '/materials').then(setLibrary).catch(e => setError(e.message))
  }, [spaceId])
  const refs = useMaterialRefs(library || [], lesson.materials.map(m => m.id))
  const missing = refs.selected.some(m => !m.revision)
  const changed = refs.selected.some(m => lesson.materials.some(ref => ref.id === m.id && ref.revision !== m.revision))
  return (
    <Modal title="本课资料" onClose={busy ? undefined : close}>
      <div className="stack" inert={!!busy}>
        {library ? <>
          <p>后续讲解和复测会使用下列资料的当前版本，已经保存的课堂记录会保留。</p>
          {refs.tags}
          {missing && <small className="review">请移除失效的资料，再确认选择。</small>}
          {changed && <small className="review">所选资料已有新版，确认后将使用新版。</small>}
          <div className="row spread wrap">
            {refs.picker}
            <button className="btn primary" disabled={missing} onClick={async () => {
              try { await save(references(refs.selected)) } catch (e) { setError(e.message) }
            }}>确认资料</button>
          </div>
        </> : !error && <p>正在读取资料…</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

function Finish({ lesson, turn, spaceId, select, ready, configureAI, openSetup, notify }) {
  const [links, setLinks] = useState({})
  const [attempt, setAttempt] = useState(0)
  const [joint, setJoint] = useState(false)
  const [cards, setCards] = useState(false)
  const { subject, topic, stage } = lesson
  useEffect(() => {
    let active = true
    setLinks({})
    Promise.all([
      api('/roadmap/' + spaceId),
      lesson.materials.length ? api('/lessons/' + spaceId + '/list', { timeZone: timeZone() })
        .catch(e => ({ lessons: [], error: e.message })) : { lessons: [] },
    ]).then(([map, { lessons, error }]) => {
      if (active) setLinks({ ...lessonLinks(lesson, map, lessons), error })
    }).catch(e => { if (active) setLinks({ error: e.message }) })
    return () => { active = false }
  }, [spaceId, lesson, attempt])
  const { next, items } = links
  function practice(config) {
    setJoint(false)
    openSetup({ ...config, request: '用不同情境的新题检验各知识点的理解和运用，题面不提示解法。' })
  }
  return (
    <section className="lesson-finish stack">
      <strong className="row"><CircleCheck size={19} />
        {stage === 'result' ? '已完成复测' : '本课已完成 · ' + lesson.dueDate + ' 复测'}
      </strong>
      <small>课堂问答单独保存。想在学习地图中检验掌握情况，可以再做一组针对练习。</small>
      <div className="row wrap">
        <button className="btn" onClick={() => openSetup({ subject, topic, count: 3, source: 'generate' })}>针对练习</button>
        {items?.length > 1 && <button className="btn" aria-haspopup="dialog" onClick={() => setJoint(true)}>知识点联练</button>}
        {ready && <button className="btn" onClick={() => setCards(true)}><Layers />AI 制卡</button>}
        {next && <button className="link" onClick={() => select(next)}>下一课 · {next.topic}<ArrowRight /></button>}
      </div>
      {links.error && <div className="row wrap" role="alert">
        <small className="error">{links.error}</small>
        <button className="link" onClick={() => setAttempt(n => n + 1)}>重新读取关联知识点</button>
      </div>}
      {joint && items && <Modal title="知识点联练" onClose={() => setJoint(false)}>
        <div className="stack">
          <small className="muted">保留本课，再选至少一个前置或同章已学知识点。练习设置只带入学科和考点，不含课堂问答和笔迹。</small>
          <PracticeSelection items={items} action="设置联练" minSelected={2} onConfirm={practice} />
        </div>
      </Modal>}
      {cards && <CardGenerator {...{ spaceId, ready, configureAI }} initial={{ subject, topic, request: turn.text, count: 3 }}
        hint="已带入本节反馈文字，可修改后再生成。" onClose={() => setCards(false)}
        onSaved={message => { setCards(false); notify(message) }} />}
    </section>
  )
}

export function Classroom({ path, initial, select, material, ready, configureAI, spaceId, ...actions }) {
  const [lesson, setLesson] = useState(initial)
  const [view, setView] = useState()
  const [asking, setAsking] = useState(false)
  const [readings, setReadings] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState()
  const end = useRef()
  const outline = useRef()
  const active = lesson?.stage
  const step = view || active
  const live = step === active
  const index = sequence.indexOf(step)
  useAIOverlay(busy === 'loading' ? '' : busy)

  async function open() {
    setError(null)
    setBusy('loading')
    try {
      setLesson(await api(path + '/open', { timeZone: timeZone() }))
      setView(null)
    } catch (e) {
      setError(e)
    } finally {
      setBusy('')
    }
  }
  useEffect(() => { if (!initial) open() }, [path])
  useEffect(() => {
    if (active !== 'summary' || lesson.due) return
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 100)
    // Keep a summary left open overnight ready for the next day's retest.
    // Ignore the refresh if another action has already advanced the lesson.
    const timer = setTimeout(async () => {
      try {
        const data = await api(path + '/open', { timeZone: timeZone() })
        setLesson(current => current.revision === data.revision ? data : current)
      } catch (e) {
        setError(e)
      }
    }, midnight.getTime() - Date.now())
    return () => clearTimeout(timer)
  }, [active, lesson?.revision, lesson?.due, path])
  useLayoutEffect(() => {
    if (!step) return
    window.scrollTo(0, 0)
    const nav = outline.current
    const button = nav.children[index]
    function center() {
      nav.scrollLeft = button.offsetLeft - (nav.clientWidth - button.offsetWidth) / 2
    }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [step, index])
  function close() {
    setAsking(false)
    setError(null)
  }
  async function update(materials) {
    setBusy('正在更新资料')
    try {
      setLesson(await api(path + '/materials', { revision: lesson.revision, materials, timeZone: timeZone() }, 'PUT'))
      setReadings(false)
      setError(null)
    } finally {
      setBusy('')
    }
  }
  async function send(action, text, attachments) {
    if (busy) return
    setError(null)
    setBusy(action === 'ask' ? '正在准备讲解' : action === 'retest' ? '正在准备复测题' : '正在看你的回答')
    try {
      const focus = action === 'ask' ? step : undefined
      const data = await api(path + '/turn', { revision: lesson.revision, action, text, attachments, focus, timeZone: timeZone() })
      setLesson(data)
      close()
      if (action === 'ask') requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'nearest' }))
      else setView(null)
    } catch (e) {
      setError(e)
    } finally {
      setBusy('')
    }
  }
  const warning = error && <div className="row wrap" role="alert">
    <span className="error">{error.message}</span>
    {(!lesson || error.status === 409) && <>
      <button className="link" onClick={open} disabled={!!busy}><RefreshCw />重新打开课程</button>
      {lesson && <button className="link" onClick={() => setReadings(true)}>更新资料</button>}
    </>}
  </div>
  const back = <button className="link" onClick={() => select()}><ArrowLeft />我的课程</button>
  if (!lesson) return <div className="lessons stack">{back}{warning || '正在读取课堂记录…'}</div>
  const main = lesson.turns.filter(t => t.input?.action !== 'ask')
  const turn = main[index]
  const followups = lesson.turns.filter(t => t.input?.action === 'ask' && t.input.focus === step)
  const due = live && lesson.due
  const review = due && step === 'summary'
  const connect = <button className="btn primary" onClick={configureAI}>连接 AI</button>
  const content = <>
    {turn.verdict && <details key={step} className="lesson-feedback">
      <summary><span data-verdict={turn.verdict}>{verdicts[turn.verdict]}</span>查看上一问和我的回答</summary>
      <Rich text={main[index - 1].question} />
      <Response input={turn.input} />
    </details>}
    <Teaching turn={turn} material={material} />
    {turn.question && <section className="lesson-question">
      <h3>{step === 'guide1' ? '试一试 · 第一步' : step === 'guide2' ? '试一试 · 第二步' : '请你回答'}</h3>
      <Rich text={turn.question} />
    </section>}
    {followups.map((reply, i) => <div className="lesson-followup stack" key={i}
      ref={i === followups.length - 1 ? end : undefined}>
      <Response input={reply.input} />
      <Teaching turn={reply} material={material} />
    </div>)}
    {ready ? <div className="lesson-tools row wrap">
      <button className="link" onClick={() => { setAsking(true); setError(null) }}><MessageCircleQuestion />追问</button>
      <button className="link" onClick={() => send('ask', '请换个讲法，用更直观的例子把这一步讲清楚。')}><Repeat2 />换个讲法</button>
    </div> : !review && connect}
  </>
  return (
    <div className="lessons classroom" inert={!!busy}>
      <div className="lesson-title row spread wrap">
        <div className="stack">
          <small>{[lesson.subject, lesson.stageLabel].filter(Boolean).join(' · ')}</small>
          <h1>{lesson.topic}</h1>
        </div>
        {back}
      </div>
      <div className="lesson-layout">
        <aside className="lesson-outline">
          <nav aria-label="课堂步骤" ref={outline}>
            {sequence.map((key, i) => (
              <button key={key} disabled={i >= main.length} aria-current={key === step ? 'step' : undefined}
                onClick={() => setView(key)}>
                <span>{i < main.length - 1 || active === 'result' ? <Check size={15} /> : i + 1}</span>
                {lessonSteps[key]}
              </button>
            ))}
          </nav>
          <div className="lesson-sources">
            <button className="link" onClick={() => setReadings(true)}><BookOpen />本课资料 · {lesson.materials.length}</button>
            {lesson.materials.map(ref => <button key={ref.id} onClick={() => material(ref.id)}>{ref.title}<ChevronRight size={14} /></button>)}
          </div>
        </aside>
        <article className="lesson-body stack">
          <header className="row spread wrap">
            <h2>{review ? '准备隔日复测' : lessonSteps[step]}</h2>
            <small>{!live ? '回看' : '进度已保存'} · {index + 1} / {sequence.length}</small>
          </header>
          {review ? <>
            <p>复测已到期。先凭记忆独立做一道新题，提交后再核对解法。</p>
            {ready ? <button className="btn primary" onClick={() => send('retest')}>开始复测<ArrowRight /></button> : connect}
            <details className="lesson-recap">
              <summary>先回顾课堂小结</summary>
              <div className="stack">{content}</div>
            </details>
          </> : content}
          {!live && <div className="lesson-return stack">
            {main[index + 1].input.action === 'answer' && <><small>我的回答</small><Response input={main[index + 1].input} /></>}
            <div className="row spread wrap">
              <button className="link" onClick={() => setView(sequence[index + 1])}>下一步<ChevronRight /></button>
              <button className="btn" onClick={() => setView(null)}>回到当前进度</button>
            </div>
          </div>}
          {/* Keep an unsent response mounted while the learner revisits an earlier step. */}
          {ready && main.at(-1).question && <div hidden={!live}>
            <Composer key={active} {...{ send, busy }} />
          </div>}
          {!asking && warning}
          {live && !turn.question && !review &&
            <Finish {...{ lesson, turn, spaceId, select, ready, configureAI, ...actions }} />}
        </article>
      </div>
      {asking && <Composer asking={step} {...{ busy, send, close }} error={warning} />}
      {readings && <Readings {...{ lesson, spaceId, busy }} close={() => setReadings(false)} save={update} />}
    </div>
  )
}
