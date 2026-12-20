import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Check, ChevronRight, Sparkles } from 'lucide-react'
import { cardKey, cardKinds, cardTopics, maxCardBatch } from '../shared/cards'
import { api } from './api'
import { EditorModal, Modal } from './ui'
import { useAttachments } from './Attachments'
import { useMaterialRefs } from './MaterialRefs'
import { AIActivity } from './AIActivity'
import { CardFields, cardFormValue } from './CardEditor'
import { CardDrafts } from './CardDrafts'
import './aiCards.css'

const kinds = { auto: '智能选择', ...cardKinds }

function markDuplicates(rows, existing) {
  const seen = new Set(existing.map(cardKey))
  return rows.map(row => {
    const key = cardKey(row.card)
    const duplicate = seen.has(key)
    seen.add(key)
    return { ...row, duplicate, selected: !duplicate && row.selected }
  })
}

export default function AICards({
  spaceId, initial = {}, crop, material, hint, suggestions, ready, configureAI, onClose, onSaved,
}) {
  const path = '/cards/' + spaceId
  const [settings, setSettings] = useState(() => ({
    subject: '', request: '', kind: 'auto', ...initial, topics: cardTopics(initial), topicDraft: '',
  }))
  const original = useRef(settings)
  const [materials, setMaterials] = useState()
  const [existing, setExisting] = useState(suggestions || [])
  const [rows, setRows] = useState([])
  const [batch, setBatch] = useState()
  const [saved, setSaved] = useState(0)
  const [review, setReview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const top = useRef()
  const alert = useRef()
  const uploadedCrop = useRef()
  const files = useAttachments([], !!busy, crop ? 1 : 0)
  const refs = useMaterialRefs(materials || (material ? [material] : []), material ? [material.id] : [])
  const { value, selected: names, problem } = cardFormValue(settings)
  const { subject, request, kind, count } = value
  const images = files.attachments.filter(f => f.mime.startsWith('image/'))
  const image = kind === 'image'
  const selected = rows.filter(row => row.selected)
  const hasSource = crop || request.trim() || names.length || files.attachments.length || refs.ids.length
  const automatic = count === undefined
  const limit = count ?? maxCardBatch
  const validCount = automatic || (Number.isInteger(count) && count >= 1 && count <= maxCardBatch)
  const remaining = batch?.settings === settings ? batch.remaining : []
  const locked = !!busy || files.uploading

  useEffect(() => {
    top.current.closest('dialog').scrollTop = 0
  }, [review])
  useEffect(() => {
    alert.current?.scrollIntoView({ block: 'nearest' })
  }, [error])
  function changed() {
    return rows.length > 0 || files.attachments.length > 0 || JSON.stringify(settings) !== JSON.stringify(original.current)
      || JSON.stringify(refs.ids) !== JSON.stringify(material ? [material.id] : [])
  }
  function update(patch) {
    setSettings(current => ({ ...current, ...patch }))
    setError('')
  }
  function showReview(value) {
    setReview(value)
    setError('')
  }
  async function run(action, fn) {
    if (locked) return
    setBusy(action)
    setError('')
    try {
      await fn()
    } catch (e) {
      if (action === 'generate' && e.status === 409 && refs.ids.length) {
        refs.setIds([])
        setMaterials(undefined)
      }
      setError(e.message)
    } finally {
      setBusy('')
    }
  }
  function pickMaterials() {
    run('materials', async () => {
      const list = await api('/spaces/' + spaceId + '/materials')
      setMaterials(list)
      if (refs.selected.some(ref => list.find(m => m.id === ref.id)?.revision !== ref.revision)) {
        refs.setIds([])
        setError('所选资料已变化，请重新选择后制卡')
        return
      }
      refs.openPicker()
    })
  }
  function generate() {
    setConfirm(false)
    run('generate', async () => {
      // Comparing with private cards happens here and during save. Never
      // send the existing collection to the model as negative examples.
      const collection = suggestions && !saved ? suggestions : (await api(path + '/list', {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      })).cards
      const attachments = files.attachments.map(({ id }) => ({ id }))
      if (crop) {
        uploadedCrop.current ??= await api('/attachments', { name: crop.startsWith('data:image/png') ? '手写选区.png' : '手写选区.jpg', dataUrl: crop })
        attachments.unshift({ id: uploadedCrop.current.id })
      }
      const { cards, topics } = await api(path + '/generate', {
        ...value, materials: refs.selected.map(({ id, revision }) => ({ id, revision })),
        attachments,
      })
      setExisting(collection)
      setBatch({ settings, topics, remaining: names.slice(limit) })
      setRows(markDuplicates(cards.map(card => ({ card, selected: true })), collection))
      showReview(true)
    })
  }
  function save(continueBatch = false) {
    run('save', async () => {
      const result = selected.length ? await api(path + '/batch', { cards: selected.map(row => row.card) }) : { saved: 0 }
      const total = saved + result.saved
      if (!continueBatch) {
        onSaved('已保存 ' + total + ' 张记忆卡' + (result.skipped ? '，本批跳过 ' + result.skipped + ' 张重复卡片' : ''))
        return
      }
      // Saving advances only the form. A new model call still requires a click.
      setSaved(total)
      setRows([])
      setBatch(null)
      update({ topics: remaining, topicDraft: '', count: automatic ? undefined : Math.min(count, remaining.length) })
      showReview(false)
    })
  }
  const invalidImage = image && (images.length + Number(!!crop) !== 1 || !!refs.ids.length)
  return (
    <EditorModal wide title="AI 制卡" hasChanges={changed}
      onClose={locked ? undefined : saved ? () => onSaved('已保存 ' + saved + ' 张记忆卡') : onClose}>
      <div className="ai-cards stack" ref={top}>
        {review ? <>
          <div className="ai-cards-review row spread wrap">
            <button className="link" disabled={locked} onClick={() => showReview(false)}>
              <ArrowLeft />调整要求
            </button>
            <small>请核对答案、公式和遮挡范围。草稿还未保存。</small>
          </div>
          <CardDrafts {...{ spaceId, rows }} requestedTopics={batch.topics} requestedSubject={batch.settings.subject}
            suggestions={existing} busy={locked}
            setRows={change => setRows(current => markDuplicates(change(current), existing))} />
        </> : <div className="stack ai-card-options" inert={!!busy}>
          {saved > 0 && <small role="status">已保存 {saved} 张记忆卡。核对剩余知识点后，可继续生成下一批。</small>}
          {crop && <div className="stack">
            <img src={crop} alt="制卡手写选区" style={{ maxWidth: '100%', maxHeight: 140, objectFit: 'contain' }} />
            <small>生成时只附上这块选区和你在这里添加的资料，其他草稿页不会随卡片发送。</small>
          </div>}
          <CardFields {...{ spaceId, update, problem }} form={settings} selected={names} suggestions={existing} optional />
          <div className="pair">
            <label className="field">卡片类型
              <select value={kind} onChange={e => update({ kind: e.target.value })}>
                {Object.entries(kinds).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            <label className="field">生成张数（可留空）
              <input type="number" placeholder="自动" min="1" max={maxCardBatch} inputMode="numeric" value={count ?? ''}
                aria-invalid={!validCount} onChange={e => update({ count: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
          </div>
          {!validCount ? <small className="review" role="status">请输入 1 到 {maxCardBatch} 之间的整数，或留空自动决定张数。</small> :
            automatic ? <small>AI 根据内容自动决定张数，每批最多 {maxCardBatch} 张。</small> :
            <small>目标为 {count} 张，资料不足时可能少出。清空数字可恢复自动。</small>}
          {names.length > 1 && validCount && <div className="row wrap ai-card-distribution">
            {limit < names.length ?
              <small className="review" role="status">本次按顺序只为前 {limit} 个制卡，保存时可继续下一批。</small> :
              automatic ? <small className="muted" role="status">优先覆盖这 {names.length} 个知识点，按各点的内容分配张数。</small> :
              <small className="muted" role="status">在 {names.length} 个知识点间均分，每点约 {Math.floor(count / names.length)}
                {count % names.length ? '–' + Math.ceil(count / names.length) : ''} 张。</small>}
            {count !== Math.min(maxCardBatch, names.length) &&
              <button className="link" type="button" onClick={() => update({ count: Math.min(maxCardBatch, names.length) })}>
                {names.length > maxCardBatch ? '每批 ' + maxCardBatch + ' 张' : '每点一张'}
              </button>}
          </div>}
          {kind === 'auto' && <small>根据内容选择问答或公式补全。需要在图上框选时，请选「图片挖空」。</small>}
          {image && <small className={invalidImage ? 'review' : ''}>
            请添加一张要挖空的图片，可附文字说明。{refs.ids.length > 0 && '请先取消引用知识库资料。'}
          </small>}
          <div className="field">
            <label htmlFor="card-requirements">制卡要求或原文</label>
            <div className="composer requirements" onPaste={files.onPaste} onDrop={files.onDrop}
              onDragOver={e => e.preventDefault()}>
              <textarea id="card-requirements" value={request} maxLength={12000}
                rows={Math.min(10, Math.max(5, request.split('\n').length))}
                placeholder="粘贴笔记或描述想记住的内容，例如「把钠与水反应的现象和原因拆成简短问答」"
                onChange={e => update({ request: e.target.value })} />
              {files.previews}
              {refs.tags}
              <div className="row wrap">
                {files.picker}
                {!image && (materials ? refs.picker :
                  <button type="button" className="ref-button" aria-label="引用知识库" onClick={pickMaterials}>
                    <BookOpen size={17} />{busy === 'materials' ? '读取中…' : '知识库'}
                  </button>)}
                <small className="ml">{request.length} / 12000</small>
              </div>
            </div>
          </div>
          {hint && <small>{hint}</small>}
          <small>生成时会将上面的文字、所选资料及其中的图片、添加的附件发送给 OpenAI。生成后可以逐张编辑和选择。</small>
        </div>}
        {error && <div ref={alert} className="error" role="alert">{error}</div>}
        <footer className={'row spread wrap' + (review ? ' keep-visible' : '')}>
          {review ? <>
            <small>已选 {selected.length} / {rows.length} 张</small>
            {!!remaining.length && <button className="link ml" disabled={locked}
              onClick={() => save(true)}>{selected.length ? '保存并继续' : '跳过本批'} · 余 {remaining.length} 个考点</button>}
            <button className="btn primary" disabled={locked || !selected.length} onClick={() => save()}>
              <Check />{busy === 'save' ? '保存中…' : '保存所选'}
            </button>
          </> : <>
            {!!rows.length && <button className="link" disabled={locked} onClick={() => showReview(true)}>
              原草稿 · {rows.length} 张<ChevronRight />
            </button>}
            {ready ? <button className="btn primary ml" disabled={locked || !validCount || !!problem || !hasSource || invalidImage || !!files.problem}
              onClick={() => rows.length ? setConfirm(true) : generate()}>
              {busy === 'generate' ? <AIActivity>正在生成草稿</AIActivity> :
                <><Sparkles />{rows.length ? '重新生成' : '生成草稿'}</>}
            </button> : <button className="btn primary ml" onClick={configureAI} disabled={locked}>连接 AI<ChevronRight /></button>}
          </>}
        </footer>
      </div>
      {confirm && <Modal title="重新生成卡片？" onClose={() => setConfirm(false)}>
        <div className="stack">
          <p>新的草稿将替换这批草稿和手动修改。生成失败时会保留原草稿。</p>
          <div className="row">
            <button className="btn" onClick={() => setConfirm(false)}>取消</button>
            <button className="btn primary" onClick={generate}>确认重新生成</button>
          </div>
        </div>
      </Modal>}
    </EditorModal>
  )
}
