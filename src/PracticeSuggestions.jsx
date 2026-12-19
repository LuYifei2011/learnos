import { AIActivity } from './AIActivity'
import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, RefreshCw, Sparkles } from 'lucide-react'
import { practiceTopics } from '../shared/topics'
import { bankExample } from '../shared/bankExample'
import { api } from './api'
import './practiceSuggestions.css'

const labels = {
  mistake: '错题补练', verify: '待巩固', review: '到期复习',
  unseen: '未练考点', challenge: '进阶挑战', starter: '入门练习',
}
const pageSize = 4

// Match the same subject and topic constraints as the question bank. Without
// an AI connection, put suggestions the learner can start immediately first.
function options(items, ready, materials) {
  const topics = !ready && practiceTopics(materials, true)
  const choices = items.map(item => {
    const { subject, topic, request, count, retryId, category } = item
    if (!ready) {
      if (retryId) return { item, name: '原题重练', count: 1, retryId }
      if (category === 'starter' && subject === bankExample[0].subject && topic === bankExample[0].tags[0])
        return { item, name: '试做例题', count: 1, example: true }
      const available = materials.filter(m => m.question && m.subject === subject && topics(m).includes(topic)).length
      if (available) {
        const size = Math.min(available, count)
        const config = { source: 'bank', subject, topic, count: size, primaryOnly: true, localGrading: true }
        return { item, name: '题库练习', count: size, config }
      }
    }
    return { item, name: 'AI 出题', count, needsAI: !ready, config: { source: 'generate', subject, topic, count, request } }
  })
  return ready ? choices : choices.sort((a, b) => Number(!!a.needsAI) - Number(!!b.needsAI))
}

export default function PracticeSuggestions({
  visible, spaceId, materials, ready, configureAI, begin, customize, busy, error, setError,
}) {
  const path = '/study/' + spaceId + '/suggestions'
  const [data, setData] = useState()
  const [loading, setLoading] = useState('')
  const [problem, setProblem] = useState('')
  const [selected, setSelected] = useState()
  const [ai, setAI] = useState(false)

  function show(personalized) {
    setAI(personalized)
    setSelected(null)
    setProblem('')
  }
  async function load(subject, personalized = false) {
    setLoading(personalized ? 'ai' : 'local')
    setError('')
    setProblem('')
    try {
      const result = personalized ? await api(path, { subject }) : await api(path + '?subject=' + encodeURIComponent(subject))
      setData(personalized ? { subject, subjects: result.subjects, picks: result.suggestions, suggestions: result.alternatives }
        : { ...result, subject })
      show(personalized)
    } catch (e) {
      setProblem(e.message)
      if (e.status === 409) setData(null)
    } finally {
      setLoading('')
    }
  }
  useEffect(() => { load('') }, [path])

  const choices = useMemo(() => options((ai ? data?.picks : data?.suggestions) || [], ready, materials),
    [ai, data, ready, materials])
  if (!visible) return null

  // Connecting AI can reorder the list. Keep the selected topic even if it
  // moves to a different page when the source switches to generation.
  const index = Math.max(0, choices.findIndex(c => c.item.id === selected))
  const choice = choices[index]
  const offset = index - index % pageSize
  const group = choices.slice(offset, offset + pageSize)
  const locked = busy || !!loading
  function select(id) {
    setSelected(id)
    setError('')
  }

  return (
    <div className="practice-suggestions" aria-busy={locked}>
      {data && (
        <>
          <div className="suggest-tools">
            <select aria-label="建议学科" value={data.subject} disabled={locked} onChange={e => load(e.target.value)}>
              <option value="">全部学科</option>
              {data.subjects.map(subject => <option key={subject}>{subject}</option>)}
            </select>
            {ready ? (
              <button type="button" className="btn" disabled={locked || !choices.length} onClick={() => load(data.subject, true)}>
                <Sparkles />{loading === 'ai' ? '正在分析…' : ai ? '重新推荐' : '让 AI 推荐'}
              </button>
            ) : (
              <button type="button" className="link" disabled={locked} onClick={configureAI}><Sparkles />连接 AI</button>
            )}
          </div>
          <small className="muted">{ready
            ? 'AI 推荐会向 OpenAI 发送本空间的候选考点和你的作答结果摘要。'
            : '题库练习和原题重练可直接开始。连接 AI 后还能获取个性化建议和新题。'}</small>
        </>
      )}
      {loading && <span role="status" className="muted">{loading === 'ai' ? <AIActivity>正在挑选考点、安排题量</AIActivity> : '正在读取学习地图…'}</span>}
      {problem && (
        <div className="row spread wrap" role="alert">
          <span className="error">{problem}</span>
          <button type="button" className="link" disabled={locked} onClick={() => load(data?.subject || '')}>刷新建议</button>
        </div>
      )}
      {choice ? (
        <>
          <div className="suggest-heading">
            <strong>{ai ? 'AI 精选' : choice.item.category === 'starter' ? '试试这些主题' : '根据学习地图推荐'}</strong>
            {data.picks && (
              <button type="button" className="link" disabled={locked} onClick={() => { setError(''); show(!ai) }}>
                {ai ? '全部建议' : '查看 AI 精选'}
              </button>
            )}
            {choices.length > pageSize && (
              <button type="button" className="link" disabled={locked} onClick={() => select((choices[offset + pageSize] || choices[0]).item.id)}>
                <RefreshCw />换一组
              </button>
            )}
          </div>
          <div className="suggest-list" role="radiogroup" aria-label="选择一组练习">
            {group.map(({ item, name, count, needsAI, example }) => (
              <label key={item.id}>
                <input type="radio" name="suggestedPractice" checked={item === choice.item} disabled={locked}
                  onChange={() => select(item.id)} />
                <span>
                  <span className="suggest-meta">
                    <b data-category={item.category}>{labels[item.category]}</b>
                    <span>{item.subject}</span>
                    <span>{needsAI ? '需连接 AI' : name} · {count} 题</span>
                  </span>
                  <strong>{item.topic}</strong>
                  {item.category !== 'starter' && <small>{item.reason}</small>}
                  {(ai || item.category === 'starter') && <span className="suggest-goal">{example ? bankExample[0].title : item.request}</span>}
                </span>
              </label>
            ))}
          </div>
          <div className="suggest-foot">
            {error && <span className="error" role="alert">{error}</span>}
            <div className="row wrap">
              {choice.config && (
                <button type="button" className="link" disabled={locked} onClick={() => customize(choice.config)}>调整设置</button>
              )}
              {ready && choice.item.retryId && (
                <button type="button" className="link" disabled={locked}
                  onClick={() => begin({ retryId: choice.item.retryId })}>重练原题</button>
              )}
              <button type="button" className="btn primary ml" disabled={locked}
                onClick={() => choice.needsAI ? configureAI() : begin(choice)}>
                {busy && choice.config?.source === 'generate' ? <AIActivity>正在出题</AIActivity>
                  : busy ? '准备题目中…' : choice.needsAI ? '连接 AI 出题' : '开始练习 · ' + choice.count + ' 题'}
                {!busy && <ArrowRight />}
              </button>
            </div>
          </div>
        </>
      ) : data && !loading && (
        <p className="muted">暂时没有可推荐的考点。可以切换学科、在学习地图中核对未学标记，或手动设置练习。</p>
      )}
    </div>
  )
}
