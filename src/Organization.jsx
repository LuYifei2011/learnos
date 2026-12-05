import { useMemo, useState } from 'react'
import { ArrowRight, Info, ListTree, RefreshCw, Undo2 } from 'lucide-react'
import { organizationImpact } from '../shared/organization'
import { api } from './api'
import { Modal } from './ui'
import './organization.css'

const labels = {
  tags: '标签', topic: '主知识点', aliases: '同义名', book: '教材',
  chapter: '章节', parent: '上位', prerequisites: '前置',
}

export function OrganizationScope({ count, available }) {
  const [show, setShow] = useState(false)
  if (!available) return <p className="exam-hint muted">当前空间没有资料，请先在知识库添加或导入。</p>
  return (
    <div className="org-scope">
      <button type="button" aria-describedby="org-help" aria-expanded={show}
        onClick={() => setShow(!show)}
        onPointerEnter={e => e.pointerType === 'mouse' && setShow(true)}
        onPointerLeave={e => e.pointerType === 'mouse' && setShow(false)}
        onFocus={e => e.currentTarget.matches(':focus-visible') && setShow(true)}
        onBlur={() => setShow(false)} onKeyDown={e => e.key === 'Escape' && setShow(false)}
      >
        {count ? '只整理指定的 ' + count + ' 份完整资料' : '自动选取本空间最多 24 份资料摘要'}
        <Info size={15} />
      </button>
      <span id="org-help" role="tooltip" hidden={!show}>
        可通过「知识库」指定最多 8 份完整资料。AI 还会参考同学科已有的知识点名称，不附学习记录。确认后才会修改。
      </span>
    </div>
  )
}

function valueText(value) {
  if (value && typeof value === 'object')
    return [value.stage, value.topic, Array.isArray(value.aliases) && value.aliases.length &&
      '（' + value.aliases.join('、') + '）'].filter(Boolean).join(' ')
  return value
}

function display(value, empty) {
  if (!Array.isArray(value)) return valueText(value) || empty
  return value.length ? value.map((v, i) => (
    <span key={i} className="org-term">{valueText(v)}{i < value.length - 1 && '、'}</span>
  )) : empty
}

function Changes({ fields }) {
  return (
    <dl className="org-diff">
      {Object.entries(fields).map(([name, field]) => (
        <div key={name}>
          <dt>{labels[name] || name}</dt>
          <dd>
            <span>{display(field.before, '未设置')}</span>
            <ArrowRight size={15} aria-label="改为" />
            <strong>{display(field.after, '清空')}</strong>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Notes({ lines, error }) {
  if (!lines?.length) return null
  return (
    <div className={error ? 'error' : undefined}>
      {lines.slice(0, 2).map(line => <p key={line}>{line}</p>)}
      {lines.length > 2 && (
        <details>
          <summary>其余 {lines.length - 2} 项{error ? '冲突' : '影响'}</summary>
          {lines.slice(2).map(line => <p key={line}>{line}</p>)}
        </details>
      )}
    </div>
  )
}

function OrganizationPreview({ pair, space, materials, open, path, update, refresh, close }) {
  const { state, items, appliedIds = [] } = pair.organization
  const draft = state === 'draft'
  const undo = state === 'applied'
  const writable = space.role !== 'viewer'
  const [choices, setChoices] = useState(() => items.map(item => item.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const index = useMemo(() => new Map(materials.map(m => [m.id, m])), [materials])
  const current = item => index.get(item.id)?.revision === item.revision + Number(undo)
  const available = items.filter(current)
  const selected = draft ? available.filter(item => choices.includes(item.id)) : items.filter(item => appliedIds.includes(item.id))
  const stale = draft ? available.length < items.length : undo && !selected.every(current)
  const all = available.length > 0 && selected.length === available.length
  const impact = useMemo(() =>
    draft && selected.length ? organizationImpact(materials, selected) : null,
    [materials, items, state, choices])
  const blocked = !selected.length || impact?.errors.length > 0 || (undo && stale)
  async function reload(message = '') {
    setBusy(true)
    try {
      await refresh()
      setError(message ? message + ' 已刷新，请重新核对。' : '')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (busy || blocked || !writable) return
    setBusy(true)
    setError('')
    try {
      const action = draft
        ? { action: 'apply', ids: selected.map(item => item.id), impactKey: impact.key }
        : { action: 'undo' }
      const result = await api(path, { requestId: pair.requestId, ...action }, 'PUT')
      update(result)
      close()
    } catch (e) {
      if (e.status === 409 || !e.status) return reload(e.message)
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Modal wide title={draft ? '预览知识库修改' : '知识库修改记录'} onClose={busy ? undefined : close}>
      <div className="org-preview">
        <div className="org-head">
          <strong>{space.name}</strong>
          <span>{space.personal ? '仅自己可见' : '修改和撤销影响本空间所有成员'}</span>
          {draft && writable && (
            <label>
              <input type="checkbox" checked={all} ref={el => { if (el) el.indeterminate = !all && selected.length > 0 }}
                disabled={busy || !available.length}
                onChange={() => setChoices(all ? [] : available.map(m => m.id))} />
              全选
            </label>
          )}
        </div>
        <ol>
          {items.map(item => {
            const picked = selected.includes(item)
            return (
              <li key={item.id}>
                <div className="org-item">
                  {draft && writable && (
                    <label>
                      <input type="checkbox" aria-label={'选择 ' + item.title} checked={picked}
                        disabled={busy || !current(item)}
                        onChange={() => setChoices(picked ? choices.filter(id => id !== item.id) : [...choices, item.id])} />
                    </label>
                  )}
                  <button disabled={!index.has(item.id) || busy} title="查看资料" onClick={() => open(item.id)}>
                    {item.subject && item.subject + ' · '}{item.title}
                  </button>
                  {!draft && <small>{picked ? undo ? '已应用' : '已撤销' : '未应用'}</small>}
                  {(draft || (undo && picked)) && !current(item) && (
                    <small className="error">{index.has(item.id) ? '版本已变化' : '资料已移除'}</small>
                  )}
                </div>
                {item.reason && <p>{item.reason}</p>}
                <Changes fields={item.fields} />
              </li>
            )
          })}
        </ol>
        <footer>
          <div className="org-notes" aria-live="polite" key={choices.join(',')}>
            {error && <p className="error" role="alert">{error}</p>}
            {stale && <p className="error">{draft
              ? '已排除版本变化或移除的资料。如需修改，请重新整理。'
              : '资料有后续改动，无法整批撤销。'}</p>}
            <Notes lines={impact?.errors} error />
            <Notes lines={impact?.notes} />
          </div>
          <div className="org-actions">
            {(stale || error || !!impact?.errors.length) && (
              <button type="button" className="link" disabled={busy} onClick={() => reload()}>
                <RefreshCw size={15} />刷新
              </button>
            )}
            {!writable && <small>当前空间为只读</small>}
            {writable && draft && (
              <>
                <small>已选 {selected.length} / {items.length} 份</small>
                <button className="btn primary ml" disabled={busy || blocked} onClick={save}>确认应用</button>
              </>
            )}
            {writable && undo && (
              <>
                <small>撤销会恢复这 {selected.length} 份资料的原值。</small>
                <button className="btn ml" disabled={busy || blocked} onClick={save}>
                  <Undo2 size={16} />确认撤销
                </button>
              </>
            )}
            {(!writable || !draft && !undo) && <button className="btn ml" onClick={close}>关闭</button>}
          </div>
        </footer>
      </div>
    </Modal>
  )
}

export function Organization({ pair, busy, space, ...actions }) {
  const [editing, setEditing] = useState(false)
  const { state, items, appliedIds } = pair.organization
  const draft = state === 'draft'
  const undo = state === 'applied'
  const writable = space.role !== 'viewer'
  const count = draft ? items.length : appliedIds.length
  return (
    <section className="org-result" aria-label="知识库整理">
      <strong><ListTree size={17} />知识库整理</strong>
      <small>{draft ? '待确认' : undo ? '已应用' : '已撤销'} · {count} 份</small>
      <button className={'ml btn' + (draft && writable ? ' primary' : '')}
        disabled={busy} onClick={() => setEditing(true)}>
        {draft ? '预览修改' : undo && writable ? '查看或撤销' : '查看修改'}
      </button>
      {editing && <OrganizationPreview {...{ pair, space, ...actions }} close={() => setEditing(false)} />}
    </section>
  )
}
