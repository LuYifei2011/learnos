import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, EyeOff, Pencil } from 'lucide-react'
import { cardKinds } from '../shared/cards'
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

export function CardDrafts({ spaceId, rows, setRows, suggestions, busy }) {
  const [editing, setEditing] = useState(null)
  const available = rows.filter(r => !r.duplicate)
  const all = available.length > 0 && available.every(r => r.selected)

  function change(index, patch) {
    setRows(current => current.map((row, i) => i === index ? { ...row, ...patch } : row))
  }
  function toggleAll() {
    setRows(current => current.map(row => ({ ...row, selected: !row.duplicate && !all })))
  }
  function apply(card) {
    change(editing, { card, selected: true })
    setEditing(null)
  }
  if (!rows.length) return null
  return (
    <section className="card-drafts" aria-label="核对草稿" onSubmit={e => e.stopPropagation()}>
      <div className="row spread wrap">
        <strong>核对草稿 · {rows.length}</strong>
        <button type="button" className="link" disabled={busy || !available.length} onClick={toggleAll}>
          {all ? '取消全选' : '全选'}
        </button>
      </div>
      {rows.map(({ card, selected, duplicate }, i) => (
        <article key={i}>
          <div className="card-draft-head">
            <label>
              <input type="checkbox" checked={!duplicate && selected} disabled={busy || duplicate}
                aria-label={'选择第 ' + (i + 1) + ' 张草稿'} onChange={e => change(i, { selected: e.target.checked })} />
              <strong>{i + 1} · {cardKinds[card.kind]}</strong>
              <small>{[card.subject, card.topic].filter(Boolean).join(' · ')}</small>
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
