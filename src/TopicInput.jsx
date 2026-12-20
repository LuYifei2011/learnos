import { useLayoutEffect, useRef } from 'react'
import { Plus, X } from 'lucide-react'
import { combinedLimit, combinedModes, mixLabels } from '../shared/topics'
import { SuggestInput } from './SuggestInput'
import { TopicPicker } from './TopicPicker'

export function TopicInput({
  id, spaceId, subject, selected, draft, committed, items, getValue, pick, edit, maxLength = 4000, purpose,
}) {
  const entry = useRef(null)
  const names = new Set(committed)
  const add = name => pick(subject, [...committed, name])
  const remove = name => pick(subject, committed.filter(t => t !== name), draft)
  useLayoutEffect(() => {
    const el = entry.current
    el.scrollTop = el.scrollHeight
  }, [committed.length])
  function backspace(e) {
    if (e.key === 'Backspace' && !draft && committed.length && !e.repeat && !e.nativeEvent.isComposing &&
        e.keyCode !== 229 && e.target.matches('input')) {
      e.preventDefault()
      remove(committed.at(-1))
    }
  }
  return (
    <div className="field topic-input">
      <div className="row spread wrap">
        <label htmlFor={id}>知识点{committed.length > 0 && ' · 已选 ' + committed.length}</label>
        <TopicPicker {...{ spaceId, subject, getValue, purpose }} values={selected} onPick={pick} />
      </div>
      <div className="topic-entry" ref={entry} onKeyDown={backspace}
        onClick={e => { if (e.target === entry.current) entry.current.querySelector('input').focus() }}>
        {committed.map(name => (
          <button type="button" className="topic-chip" key={name} aria-label={'移除知识点 ' + name}
            onClick={() => remove(name)}>
            <span>{name}</span><X size={14} />
          </button>
        ))}
        <div className="topic-typing">
          <SuggestInput id={id} aria-label="知识点" items={items.filter(t => !names.has(t))}
            maxLength={maxLength} value={draft} placeholder={committed.length ? '继续添加' : getValue ? '搜索题库知识点' : '输入或选择，可多选'}
            onValueChange={edit} onCommit={add} />
          {draft.trim() && <button type="button" className="iconBtn" aria-label="添加知识点"
            onClick={() => add(draft)}><Plus size={17} /></button>}
        </div>
      </div>
    </div>
  )
}

export function CombinedKind({ kind, change, automatic }) {
  return <label className="field">综合题型
    <select value={kind} onChange={e => change(e.target.value)}>
      {automatic && <option value="">自动搭配</option>}
      {Object.keys(combinedModes).map(name => <option value={name} key={name}>
        {name === '解答题' ? '解答大题' : name === '实验题' ? '实验题（多空与简答）' : name}
      </option>)}
    </select>
  </label>
}

export function MixOptions({ mix = 'balanced', change, generate, count, selected }) {
  const description = mix === 'smart' ? 'AI 先按关联性分组，适合一起考的共用情境，其余单独出题。题量留空自动安排，也可指定多题。'
    : mix === 'combined' ? `同一情境考查全部 2–${combinedLimit} 个考点。大题按小问和步骤分别批改。`
    : mix === 'weak' ? '先覆盖不同考点，再给待巩固、待验证的考点多分题。'
    : mix === 'integrated' ? generate ? '每题结合至少两个所选知识点，按主考点记录掌握情况。'
      : '优先选同时命中多个考点的题，不足时用单考点题补齐。'
    : '逐点练习，尽量让每个知识点的题量相近。'
  return (
    <div className="topic-mix">
      <div className="segment" role="group" aria-label="组题方式">
        {Object.entries(mixLabels).filter(([value]) => generate || !['smart', 'combined'].includes(value)).map(([value, label]) =>
          <button key={value} type="button" className={mix === value ? 'current' : ''}
            aria-pressed={mix === value} onClick={() => change({ mix: value })}>{label}</button>)}
      </div>
      <small className="muted" role="status">{description}
        {!['smart', 'combined'].includes(mix) && count > 0 && count < selected.length && '题量少于考点数，部分考点不会作为主考点。'}
      </small>
      {mix === 'combined' && selected.length > combinedLimit &&
        <small className="error" role="alert">请减少到 {combinedLimit} 个以内，或选「智能综合」分组练习。</small>}
    </div>
  )
}
