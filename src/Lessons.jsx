import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, GraduationCap, RefreshCw, Trash2 } from 'lucide-react'
import { api } from './api'
import { Modal, studyDate } from './ui'
import { useAIOverlay } from './AIOverlay'
import { SuggestInput, stages } from './SuggestInput'
import { TopicPicker } from './TopicPicker'
import { useMaterialRefs } from './MaterialRefs'
import { topicsOf } from '../shared/topics'
import { lessonSeed, lessonSteps, references, timeZone } from './lesson'
import { Classroom } from './Classroom'
import './lessons.css'

function status(lesson) {
  if (lesson.stage === 'result') return '已复测'
  if (lesson.stage === 'retest') return '复测中'
  if (lesson.due) return '复测已到期'
  if (lesson.dueDate) return lesson.dueDate + ' 复测'
  return lessonSteps[lesson.stage]
}

function LessonList({ lessons, visit, select, remove }) {
  const [deleting, setDeleting] = useState()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState(lessons.length > 5 ? visit.filter || '' : '')
  const [limit, setLimit] = useState(visit.limit || 10)
  useEffect(() => {
    Object.assign(visit, { filter, limit })
  }, [visit, filter, limit])
  const rows = lessons.filter(l => [l.subject, l.topic].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => Number(b.due) - Number(a.due))
  async function discard() {
    setBusy(true)
    try {
      await remove(deleting)
      setDeleting(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="lesson-list" aria-label="我的课程">
      <div className="row spread wrap">
        <h2>我的课程 <small className="muted">{lessons.length}</small></h2>
        {lessons.length > 5 && <input type="search" value={filter} placeholder="搜索学科或知识点" aria-label="搜索我的课程"
          onChange={e => { setFilter(e.target.value); setLimit(10) }} />}
      </div>
      {rows.slice(0, limit).map(row => (
        <div className="lesson-entry" key={row.id}>
          <button onClick={() => select({ id: row.id })}>
            <span><strong>{row.topic}</strong><small>{row.subject} · {studyDate.format(row.updatedAt)}</small></span>
            <span className={row.due ? 'review' : 'blue'}>{status(row)}</span>
            <ChevronRight size={16} />
          </button>
          <button className="iconBtn" aria-label={'删除课程 ' + row.topic} onClick={() => {
            setDeleting(row)
            setError('')
          }}><Trash2 /></button>
        </div>
      ))}
      {!rows.length && <p className="muted">没有找到相关课程</p>}
      {rows.length > limit && <button className="link" onClick={() => setLimit(limit + 20)}>查看更多</button>}
      {deleting && <Modal title="删除这节课？" onClose={busy ? undefined : () => setDeleting(null)}>
        <div className="stack">
          <p>将删除「{deleting.topic}」的课堂问答和复测安排，删除后无法恢复。</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => setDeleting(null)}>取消</button>
            <button className="btn error" disabled={busy} onClick={discard}>删除课程</button>
          </div>
        </div>
      </Modal>}
    </section>
  )
}

function NewLesson({ initial, materials, lessons, path, spaceId, select, ready, configureAI, reload }) {
  const [subject, setSubject] = useState(initial?.subject || '')
  const [topic, setTopic] = useState(initial?.topic || '')
  const [level, setLevel] = useState(initial?.stageLabel || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState()
  const request = useRef()
  useEffect(() => () => { request.current = null }, [])
  const refs = useMaterialRefs(materials, initial?.materialIds)
  const missing = refs.selected.some(m => !m.revision)
  const suggestions = materials.filter(m => !subject.trim() || m.subject === subject.trim()).map(m => topicsOf(m)[0])
  const resume = lessons.find(l => l.subject === subject.trim() && l.topic === topic.trim() && l.stage !== 'result')
  useAIOverlay(busy && '正在准备课前诊断')

  async function start(event) {
    event.preventDefault()
    if (request.current || missing || !ready || !subject.trim() || !topic.trim()) return
    request.current = true
    setBusy(true)
    setError(null)
    try {
      const data = await api(path, { subject, topic, stageLabel: level, materials: references(refs.selected), timeZone: timeZone() })
      if (request.current) select({ id: data.id, data })
    } catch (e) {
      setError(e)
    } finally {
      request.current = null
      setBusy(false)
    }
  }
  function choose(subject, topic, node, step) {
    const seed = lessonSeed(node, step)
    setSubject(subject)
    setTopic(topic)
    setLevel(seed.stageLabel)
    refs.setIds(seed.materialIds)
    setError(null)
  }
  return (
    <form className="lesson-setup stack" onSubmit={start} inert={busy}>
      <div className="row spread wrap">
        <h2 className="row"><GraduationCap size={21} />准备新课</h2>
        <TopicPicker {...{ spaceId, subject }} value={topic} onPick={choose} />
      </div>
      <div className="lesson-fields">
        <label className="field">学科
          <SuggestInput required maxLength={80} items={[...materials.map(m => m.subject), '语文', '数学', '英语', '物理', '化学', '生物', '地理', '历史', '政治']}
            value={subject} onValueChange={setSubject} placeholder="选择或输入" />
        </label>
        <label className="field">学段
          <SuggestInput maxLength={40} items={stages} value={level} onValueChange={setLevel} placeholder="选填" />
        </label>
        <label className="field">本节知识点
          <SuggestInput required maxLength={200} items={suggestions} value={topic} onValueChange={setTopic}
            placeholder="例如，如何用双线桥表示电子转移" />
        </label>
      </div>
      <div>
        <div className="row spread wrap">
          {refs.picker}
          <small className="muted">{refs.ids.length ? '将结合所选原文和插图讲解' : '未选教材，将按知识点讲解'}</small>
        </div>
        {refs.tags}
        {missing && <small role="alert" className="error">请先取消引用已移除的资料。</small>}
      </div>
      {resume && <div className="lesson-resume row spread wrap">
        <span>已有同名课程 · {status(resume)}</span>
        <button type="button" className="link" onClick={() => select({ id: resume.id })}>回到这节课<ArrowRight /></button>
      </div>}
      <div className="lesson-start row spread wrap">
        <small className="muted">开课、回答、追问和复测会调用学习模型，发送本课主题、所选资料、本课对话和本次手写图。进度仅自己可见。</small>
        {ready ? <button className="btn primary" disabled={missing || !subject.trim() || !topic.trim()}>
          {resume ? '另开一节课' : '开始上课'}<ArrowRight />
        </button> : <button type="button" className="btn primary" onClick={configureAI}>连接 AI</button>}
      </div>
      {error && <div role="alert" className="row wrap">
        <span className="error">{error.message}</span>
        {error.status === 409 && <button className="link" type="button"
          onClick={() => { setError(null); reload() }}>刷新资料</button>}
      </div>}
    </form>
  )
}

export default function Lessons({ spaceId, visit, target, select, back, returnLabel, ...actions }) {
  const path = '/lessons/' + spaceId
  const [data, setData] = useState()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const id = target?.id
  const reload = () => setAttempt(n => n + 1)
  useEffect(() => {
    if (id) return
    let active = true
    setError('')
    Promise.all([api(path + '/list', { timeZone: timeZone() }), api('/spaces/' + spaceId + '/materials')])
      .then(([{ lessons }, materials]) => { if (active) setData({ lessons, materials }) })
      .catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [path, id, spaceId, attempt])
  async function remove(lesson) {
    await api(path + '/' + lesson.id, { revision: lesson.revision }, 'DELETE')
    setData(current => ({ ...current, lessons: current.lessons.filter(l => l.id !== lesson.id) }))
  }
  function go(next) {
    setData(null)
    select(next)
    window.scrollTo(0, 0)
  }
  if (id) return <Classroom key={id} path={path + '/' + id} initial={target.data} {...{ spaceId, ...actions }} select={go} />
  return (
    <div className="lessons stack">
      <div className="row spread wrap">
        <h1>AI 新课</h1>
        <button className="link" onClick={back}><ArrowLeft />返回{returnLabel}</button>
      </div>
      <p className="lesson-intro">先做一道诊断题，再跟着例题分步练习。独立作答后，明天的计划里会安排一道新题复测。</p>
      {error && <div role="alert" className="row wrap">
        <span className="error">{error}</span><button className="link" onClick={reload}><RefreshCw />重试</button>
      </div>}
      {data ? <>
        <NewLesson initial={target} {...{ ...data, spaceId, path, reload, ...actions }} select={go} />
        {!!data.lessons.length && <LessonList visit={visit} lessons={data.lessons} select={go} remove={remove} />}
      </> : !error && <p className="muted">正在读取课程和教材…</p>}
    </div>
  )
}
