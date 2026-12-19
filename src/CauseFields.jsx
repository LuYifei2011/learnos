import { useState } from 'react'
import { Check, Sparkles, Undo2 } from 'lucide-react'
import { causeLabels, causeLimit, causeNoteLimit } from '../shared/mistakeCauses'
import { EditorModal } from './ui'
import './causeFields.css'

export function CauseSummary({ cause, value }) {
  if (value?.codes.length) return <small>我的错因 · {value.codes.map(code => causeLabels[code]).join('、')}</small>
  if (value?.note?.trim()) return <small className="error">请为备注选择错因</small>
  if (!cause) return null
  return <small className="muted">{value ? '已忽略 AI 建议' : 'AI 建议 · ' + causeLabels[cause.code] + '（待确认）'}</small>
}

export function CauseFields({ cause, value, onChange }) {
  const { codes = [], note = '' } = value || {}
  const ignored = cause && value && !codes.length && !note
  function toggle(code) {
    const next = codes.includes(code) ? codes.filter(c => c !== code) : [...codes, code]
    // Keep a typed note when the student is switching the only label.
    onChange(next.length || note ? { codes: next, note } : null)
  }
  return (
    <div className="cause-fields">
      {cause && (
        <div className="cause-suggestion">
          <div className="row wrap spread">
            <strong className="row"><Sparkles size={16} />AI 建议 · {causeLabels[cause.code]}</strong>
            {!codes.includes(cause.code) && codes.length < causeLimit &&
              <button type="button" className="link" onClick={() => toggle(cause.code)}>采纳建议</button>}
          </div>
          <p>{cause.evidence}</p>
        </div>
      )}
      <div className="row spread wrap">
        <strong>我的错因</strong>
        <small className="muted">最多选 {causeLimit} 项</small>
      </div>
      <div className="cause-choices" role="group" aria-label="错因类型">
        {Object.entries(causeLabels).map(([code, label]) => {
          const selected = codes.includes(code)
          return <button key={code} type="button" aria-pressed={selected}
            disabled={!selected && codes.length >= causeLimit} onClick={() => toggle(code)}>
            {selected && <Check size={15} />}{label}
          </button>
        })}
      </div>
      {!!(codes.length || note) && (
        <label className="field">备注（选填）
          <textarea value={note} rows={2} maxLength={causeNoteLimit} placeholder="哪一步出了错？下次可以怎样检查？"
            onChange={e => onChange({ codes, note: e.target.value })} />
        </label>
      )}
      <div className="row wrap spread">
        <small className={note && !codes.length ? 'error' : 'muted'}>
          {note && !codes.length ? '请为备注选一项错因。' : ignored ? '已忽略建议。' : '只统计你选定的错因。'}
        </small>
        {value ? <button type="button" className="link" onClick={() => onChange(null)}>
          <Undo2 />{ignored ? '恢复建议' : '清除记录'}
        </button> : cause && <button type="button" className="link"
          onClick={() => onChange({ codes: [], note: '' })}>忽略建议</button>}
      </div>
    </div>
  )
}

export function CauseEditor({ cause, value, save, onClose, children }) {
  const [draft, setDraft] = useState(value ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const changed = JSON.stringify(value ?? null) !== JSON.stringify(draft)
  async function submit() {
    setSaving(true)
    try {
      await save(draft)
      onClose()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }
  return (
    <EditorModal title="记录错因" onClose={saving ? undefined : onClose} hasChanges={() => changed}>
      <div className="stack" inert={saving}>
        {children}
        <CauseFields cause={cause} value={draft} onChange={setDraft} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row wrap">
          <button type="button" className="btn primary ml" onClick={submit}
            disabled={!changed || !!(draft?.note && !draft.codes.length)}>{saving ? '正在保存…' : '保存错因'}</button>
        </div>
      </div>
    </EditorModal>
  )
}
