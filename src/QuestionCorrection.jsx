import { useState } from 'react'
import { BookOpen, ChevronRight, Sparkles, Undo2 } from 'lucide-react'
import { categories, decisions } from '../shared/correction'
import { useAIOverlay } from './AIOverlay'
import { api } from './api'
import { Preview } from './Library'
import { Rich } from './Rich'
import { EditorModal, Modal, studyDate } from './ui'
import './questionCorrection.css'

const verdicts = { valid: '未发现问题', issue: '发现问题', uncertain: '证据不足' }
const answerText = value => Array.isArray(value) ? value.join('、') : value
const gradeText = correct => correct == null ? '待核对' : correct ? '正确' : '错误'

function Sources({ item, spaceId, ready }) {
  const refs = item.materialId ? [{ id: item.materialId, title: item.title }] : item.references || []
  const [source, setSource] = useState()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function open(id) {
    setLoading(true)
    setError('')
    try {
      setSource(await api('/spaces/' + spaceId + '/materials/' + id))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <details className="correction-source">
      <summary><BookOpen size={16} />{item.source === 'generate' ? 'AI 出题' : item.materialId ? '题库原题' : '示例题'}
        {refs.length ? ' · 出题资料 ' + refs.length + ' 份' : ' · 查看题面'}</summary>
      <Rich text={item.question.prompt} blocks={item.question.blocks} values={item.state.values} />
      {item.question.options?.map((option, i) =>
        <div key={i} className="row"><b>{String.fromCharCode(65 + i)}.</b><Rich text={option} /></div>)}
      {item.result && <>
        <strong>当前参考答案与解析</strong>
        <Rich text={answerText(item.question.answer) || '未提供参考答案'} />
        <Rich text={item.question.solution} />
        <strong>当前批改</strong>
        <Rich text={item.result.feedback} />
      </>}
      {refs.length > 0 && <small className="muted">
        {item.materialId ? '保留练习创建时的题面。' : '出题时提供了这些资料，实际引用情况未知。'}
        {item.result ? '打开资料可查看知识库当前版本。' : '批改后可打开查看原文。'}
      </small>}
      {refs.map(({ id, title }) => item.result
        ? <button className="link" key={id} disabled={loading} onClick={() => open(id)}>{title}<ChevronRight /></button>
        : <small key={id}>{title}</small>)}
      {error && <small role="alert" className="error">{error}</small>}
      {source && <Preview item={source} ready={ready} onClose={() => setSource(null)} />}
    </details>
  )
}

function ReferenceEditor({ question, value, change }) {
  const { mode, options } = question
  const { prompt, answer, solution } = value
  const revised = prompt !== question.prompt
  const update = patch => change({ ...value, ...patch })
  return (
    <div className="correction-reference stack">
      <label className="field">重练题干
        <textarea rows="3" maxLength={8000} value={prompt} onChange={e => update({ prompt: e.target.value })} />
      </label>
      {['single', 'multiple'].includes(mode) ?
        <div className="field">参考答案
          <div className="row wrap" role="group" aria-label="订正参考答案">
            {options.map((_, i) => {
              const letter = String.fromCharCode(65 + i)
              const selected = answer.includes(letter)
              return <button className="btn" key={letter} aria-pressed={selected} onClick={() =>
                update({ answer: mode === 'single' ? letter : selected ? answer.filter(x => x !== letter) : [...answer, letter].sort() })
              }>{letter}</button>
            })}
          </div>
        </div> : mode === 'blanks' ? answer.map((text, index) =>
          <label className="field" key={index}>第 {index + 1} 空
            <input value={text} maxLength={8000} onChange={e => update({ answer: answer.with(index, e.target.value) })} />
          </label>) :
          <label className="field">参考答案
            <textarea rows="2" maxLength={8000} value={answer} onChange={e => update({ answer: e.target.value })} />
          </label>}
      <label className="field">参考解析
        <textarea rows="3" maxLength={8000} value={solution} onChange={e => update({ solution: e.target.value })} />
      </label>
      <small className="muted">{revised
        ? '题干有改动。订正版仅用于之后从本题发起的重练，请核对选项、插图与解析仍适用。本次作答按原题判定。'
        : '将更新本题和从本题发起的重练所用的参考答案与解析，原始版本可恢复。'}</small>
    </div>
  )
}

function Review({ review, adopt }) {
  return (
    <section className="correction-review stack">
      <strong className="row"><Sparkles size={17} />AI 核查 · {verdicts[review.verdict]}</strong>
      <Rich text={review.explanation} />
      <details>
        <summary>查看独立解答</summary>
        <Rich text={review.solution} />
      </details>
      {review.prompt && <div>建议题干<Rich text={review.prompt} /></div>}
      {review.answer && <div>建议参考答案<Rich text={answerText(review.answer)} /></div>}
      <div className="row spread wrap">
        <small>原题作答建议判为{gradeText(review.correct)}</small>
        {adopt && (review.answer || review.correct !== null) &&
          <button className="link" onClick={adopt}>将建议填入订正区<ChevronRight /></button>}
      </div>
    </section>
  )
}

export function QuestionCorrection({ item, spaceId, ready, configureAI, save, onClose }) {
  const { result, question, correction: prior } = item
  const [category, setCategory] = useState(prior?.category || (result ? '参考答案' : '题干歧义'))
  const [note, setNote] = useState(prior?.note || '')
  const [excluded, setExcluded] = useState(prior ? item.excluded : true)
  const [decision, setDecision] = useState('keep')
  const [reference, setReference] = useState()
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const open = prior?.status === 'open'
  const original = prior?.original
  const review = category === prior?.category && note.trim() === prior?.note && prior?.review
  const resetReference = () => setReference(prior?.reference || {
    prompt: question.prompt, answer: question.mode === 'text' || question.mode === 'ink'
      ? answerText(question.answer) || '' : question.answer, solution: question.solution || '',
  })
  const dirty = () => category !== (prior?.category || (result ? '参考答案' : '题干歧义')) ||
    note !== (prior?.note || '') || excluded !== (prior ? item.excluded : true) || !!reference || decision !== 'keep'
  useAIOverlay(pending === 'review' && '正在独立解题并核查', '先分析题面，再对照作答和原批改')
  function adopt() {
    if (review.answer) setReference({
      prompt: review.prompt || question.prompt, answer: review.answer, solution: review.prompt ? '' : review.solution,
    })
    if (!result.skipped) setDecision(review.correct === null ? 'unknown' : review.correct ? 'correct' : 'wrong')
    setEditing(true)
  }
  async function submit(action) {
    setError('')
    setPending(action)
    try {
      await save({ action, category, note, excluded, ...(action === 'resolve' && { decision, reference }) })
    } catch (err) {
      setError(err.message)
    } finally {
      setPending('')
    }
  }
  return (
    <EditorModal title="题目纠错" hasChanges={dirty} onClose={pending ? undefined : onClose}>
      <fieldset disabled={!!pending} className="correction stack">
        <div className="row spread wrap">
          <Sources {...{ item, spaceId, ready }} />
          {prior && <small className={item.excluded ? 'review' : 'muted'}>
            {open ? '待处理' : '已解决'} · {item.excluded ? '不计学情' : '计入学情'} · {studyDate.format(prior.at)}
          </small>}
        </div>
        <div className="field">问题类型
          <div className="row wrap" role="group" aria-label="问题类型">
            {categories.map(label => <button key={label} aria-pressed={category === label}
              onClick={() => setCategory(label)}>{label}</button>)}
          </div>
        </div>
        <label className="field">问题说明（选填）
          <textarea maxLength={2000} rows="2" value={note} onChange={e => setNote(e.target.value)}
            placeholder="例如第二个条件和图中标注不一致" />
        </label>
        {review && <Review review={review} adopt={open && !editing ? adopt : null} />}
        {!editing && <>
          <label className="row"><input type="checkbox" checked={excluded}
            onChange={e => setExcluded(e.target.checked)} />待处理期间暂不计入学情</label>
          <small className="muted">仅影响你的本次作答。排除后，正确率、周报、学习地图和推荐不再使用这题，作答与笔迹保留。</small>
          {result ? <small className="muted">点击 AI 核查会保存问题并调用两次 OpenAI。先只发题面和题图，再附参考答案、批改、作答、手写快照与问题说明。核查不会自动改判。</small> :
            <small className="muted">可先记下问题，批改后再独立解题或手动订正。</small>}
          <div className="row wrap">
            <button className={result ? 'btn' : 'btn primary'} onClick={() => submit('report')}>
              {open ? '更新问题' : prior ? '重新标为待处理' : '记录问题'}
            </button>
            {!!result && <button className="btn primary" onClick={() => ready ? submit('review') : configureAI()}>
              <Sparkles />{!ready ? '连接 AI' : review ? '重新核查' : 'AI 独立核查'}
            </button>}
          </div>
        </>}
        {(result || open) && <div className="correction-resolution stack">
          {result ? <button className="link" aria-expanded={editing} onClick={() => {
            if (editing) {
              setReference(null)
              setDecision('keep')
            }
            setEditing(!editing)
            setError('')
          }}>{editing ? '返回问题记录' : '处理与人工订正'}<ChevronRight /></button> :
            <button className="link" onClick={() => submit('resolve')}>标为已解决，恢复统计</button>}
          {editing && <>
            <label className="field">原题作答判定
              <select value={decision} onChange={e => setDecision(e.target.value)}>
                {Object.entries(decisions).map(([key, label]) =>
                  (!result.skipped || ['keep', 'omit'].includes(key)) && <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="row"><input type="checkbox" checked={!!reference}
              onChange={e => e.target.checked ? resetReference() : setReference(null)} />订正题干、参考答案或解析</label>
            {reference && <ReferenceEditor question={question} value={reference} change={setReference} />}
            <small className="muted">确认后标为已解决，按选定结果重新统计。无法自动核对的人工判分计入自评。不会修改知识库或其他人的记录。</small>
            <button className="btn primary" onClick={() => submit('resolve')}>确认处理</button>
          </>}
        </div>}
        {(original || prior?.reference) && <details>
          <summary>订正记录与原始版本</summary>
          {prior.reference && <>
            <strong>重练版本</strong>
            <Rich text={prior.reference.prompt} />
            <Rich text={answerText(prior.reference.answer)} />
            <Rich text={prior.reference.solution} />
          </>}
          {original && <>
            <strong>原始参考与批改</strong>
            <Rich text={answerText(original.answer)} />
            <Rich text={original.solution} />
            <Rich text={original.result.feedback} />
          </>}
        </details>}
        {prior && <button className="quiet" onClick={() => setConfirm(true)}>
          <Undo2 />{original ? '撤销订正并恢复原判' : '撤回纠错'}
        </button>}
        {error && <p role="alert" className="error">{error}</p>}
      </fieldset>
      {confirm && <Modal title="撤回本题纠错？" onClose={() => setConfirm(false)}>
        <div className="stack">
          <p>将移除问题记录和 AI 建议，恢复统计。{original && '本题将恢复首次订正前的参考答案和批改，之后的复评也会被撤销。'}已开始的重练不受影响。</p>
          <div className="row wrap">
            <button className="btn" onClick={() => setConfirm(false)}>取消</button>
            <button className="btn primary" onClick={() => { setConfirm(false); submit('restore') }}>确认撤回</button>
          </div>
        </div>
      </Modal>}
    </EditorModal>
  )
}
