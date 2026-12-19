import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, EyeOff, Pencil } from 'lucide-react'
import { cardKinds, cardTopics } from '../shared/cards'
import { CardEditor, CardPicture } from './CardEditor'
import { CardPrompt } from './CardPrompt'
import { Rich } from './Rich'
import './cardDrafts.css'

function Preview({ card, busy }) {
  const [revealed, setRevealed] = useState(false)
  const image = card.kind === 'image'
  return (
    <div className="card-draft-faces">
      <div>
        <div className="row spread">
          <small>卡面</small>
          {card.kind !== 'basic' && (
            <button type="button" className="link" disabled={busy} onClick={() => setRevealed(!revealed)}>
              {revealed ? <><EyeOff />查看挖空</> : <><Eye />{image ? '查看原图' : '查看补全'}</>}
            </button>
          )}
        </div>
        <CardPrompt {...{ card, revealed }} />
        {image && <CardPicture imageId={card.imageId} masks={card.masks} revealed={revealed} />}
      </div>
      <div>
        <small>答案</small>
        <Rich text={card.back} />
      </div>
    </div>
  )
}

const normalize = name => name.trim().normalize('NFKC')
// An empty filter shows every row, including the group with no topic.
const groupKey = topic => 'topic:' + normalize(topic)

function groupNames(card) {
  const names = cardTopics(card)
  return names.length ? names : ['']
}

function draftGroups(rows, subject) {
  const groups = new Map()
  rows.forEach(({ card, selected, duplicate }, index) => {
    const matches = !subject || normalize(card.subject) === subject
    for (const name of groupNames(card)) {
      const key = groupKey(name)
      if (!groups.has(key)) groups.set(key, { name, indices: new Set(), selected: 0 })
      const group = groups.get(key)
      group.indices.add(index)
      if (selected && !duplicate) {
        group.selected++
        if (matches) group.covered = true
      }
    }
  })
  return groups
}

export function CardDrafts({ spaceId, rows, setRows, suggestions, busy, requestedTopics = [], requestedSubject = '' }) {
  const [editing, setEditing] = useState(null)
  const [filter, setFilter] = useState('')
  const groups = draftGroups(rows, normalize(requestedSubject))
  const group = groups.size > 1 && groups.get(filter)
  const visible = i => !group || group.indices.has(i)
  const available = rows.filter((r, i) => visible(i) && !r.duplicate)
  const all = available.length > 0 && available.every(r => r.selected)
  const hidden = rows.filter((r, i) => !visible(i) && r.selected).length
  const missing = requestedTopics.filter(name => !groups.get(groupKey(name))?.covered)
  const coverage = '已选草稿覆盖 ' + (requestedTopics.length - missing.length) + ' / ' + requestedTopics.length + ' 个知识点'

  function change(index, patch) {
    setRows(current => current.map((row, i) => i === index ? { ...row, ...patch } : row))
  }
  function toggleAll() {
    setRows(current => current.map((row, i) => visible(i) && !row.duplicate ? { ...row, selected: !all } : row))
  }
  function apply(card) {
    // Keep the edited draft visible if it moved out of the current group.
    if (filter && (!group || !groupNames(card).some(name => groupKey(name) === filter))) setFilter('')
    change(editing, { card, selected: true })
    setEditing(null)
  }
  if (!rows.length) return null
  return (
    <section className="card-drafts" aria-label="核对草稿" onSubmit={e => e.stopPropagation()}>
      <div className="card-draft-tools">
        <strong>核对草稿 · {rows.length}</strong>
        {groups.size > 1 && <select aria-label="按知识点筛选草稿" value={filter} disabled={busy}
          onChange={e => setFilter(e.target.value)}>
          <option value="">全部知识点</option>
          {[...groups].map(([key, item]) =>
            <option key={key} value={key}>{item.name || '未标注知识点'} · {item.indices.size} 张</option>)}
        </select>}
        <button type="button" className="link" disabled={busy || !available.length} onClick={toggleAll}>
          {group ? all ? '取消本组全选' : '全选本组' : all ? '取消全选' : '全选'}
        </button>
      </div>
      {group && <small className="card-draft-note muted" role="status">
        本组已选 {group.selected} / {group.indices.size} 张{hidden > 0 && ('，其他已选的 ' + hidden + ' 张会一并保存')}
      </small>}
      {requestedTopics.length > 1 && (missing.length ?
        <details className="card-draft-note">
          <summary className="review">{coverage} · 查看未覆盖项</summary>
          <p>{missing.join('、')}</p>
        </details> : <small className="card-draft-note muted">{coverage}</small>)}
      {rows.map(({ card, selected, duplicate }, i) => visible(i) && (
        <article key={i}>
          <div className="card-draft-head">
            <label>
              <input type="checkbox" checked={!duplicate && selected} disabled={busy || duplicate}
                aria-label={'选择第 ' + (i + 1) + ' 张草稿'} onChange={e => change(i, { selected: e.target.checked })} />
              <strong>{i + 1} · {cardKinds[card.kind]}</strong>
              <small>{[card.subject, cardTopics(card).join('、')].filter(Boolean).join(' · ')}</small>
            </label>
            <button type="button" className="link" disabled={busy} aria-haspopup="dialog"
              aria-label={'编辑第 ' + (i + 1) + ' 张草稿'} onClick={() => setEditing(i)}>
              <Pencil />编辑
            </button>
          </div>
          {duplicate && <small className="review">卡面重复，修改后才能选中。</small>}
          <Preview key={card.imageId || card.kind} {...{ card, busy }} />
        </article>
      ))}
      {editing !== null && createPortal(
        <CardEditor draft {...{ spaceId, suggestions }} initial={rows[editing].card}
          onSave={apply} onClose={() => setEditing(null)} />, document.body
      )}
    </section>
  )
}
