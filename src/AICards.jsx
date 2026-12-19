import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, Check, ChevronRight, Sparkles } from 'lucide-react'
import { cardKey, cardKinds, maxCardBatch } from '../shared/cards'
import { api } from './api'
import { EditorModal, Modal } from './ui'
import { useAttachments } from './Attachments'
import { useMaterialRefs } from './MaterialRefs'
import { AIActivity } from './AIActivity'
import { CardFields } from './CardEditor'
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
  spaceId, initial = {}, material, hint, suggestions, ready, configureAI, onClose, onSaved,
}) {
  const path = '/cards/' + spaceId
  const [settings, setSettings] = useState({ subject: '', topic: '', request: '', kind: 'auto', count: 5, ...initial })
  const original = useRef(settings)
  const [materials, setMaterials] = useState()
  const [existing, setExisting] = useState(suggestions || [])
  const [rows, setRows] = useState([])
  const [review, setReview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const top = useRef()
  const alert = useRef()
  const files = useAttachments([], !!busy)
  const refs = useMaterialRefs(materials || (material ? [material] : []), material ? [material.id] : [])
  const { subject, topic, request, kind, count } = settings
  const images = files.attachments.filter(f => f.mime.startsWith('image/'))
  const image = kind === 'image'
  const selected = rows.filter(row => row.selected)
  const hasSource = request.trim() || topic.trim() || files.attachments.length || refs.ids.length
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
      const collection = suggestions || (await api(path + '/list', {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      })).cards
      const { cards } = await api(path + '/generate', {
        ...settings, materials: refs.selected.map(({ id, revision }) => ({ id, revision })),
        attachments: files.attachments.map(({ id }) => ({ id })),
      })
      setExisting(collection)
      setRows(markDuplicates(cards.map(card => ({ card, selected: true })), collection))
      showReview(true)
    })
  }
  function save() {
    run('save', async () => {
      const result = await api(path + '/batch', { cards: selected.map(row => row.card) })
      onSaved('已保存 ' + result.saved + ' 张记忆卡' + (result.skipped ? '，跳过 ' + result.skipped + ' 张重复卡片' : ''))
    })
  }
  const invalidImage = image && (images.length !== 1 || !!refs.ids.length)
  return (
    <EditorModal wide title="AI 制卡" hasChanges={changed} onClose={locked ? undefined : onClose}>
      <div className="ai-cards stack" ref={top}>
        {review ? <>
          <div className="ai-cards-review row spread wrap">
            <button className="link" disabled={locked} onClick={() => showReview(false)}>
              <ArrowLeft />调整要求
            </button>
            <small>请核对答案、公式和遮挡范围。草稿还未保存。</small>
          </div>
          <CardDrafts {...{ spaceId, rows }} suggestions={existing} busy={locked}
            setRows={change => setRows(current => markDuplicates(change(current), existing))} />
        </> : <div className="stack ai-card-options" inert={!!busy}>
          <CardFields {...{ spaceId, subject, topic, update }} suggestions={existing} optional />
          <div className="pair">
            <label className="field">卡片类型
              <select value={kind} onChange={e => update({ kind: e.target.value })}>
                {Object.entries(kinds).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            <label className="field">最多生成
              <select value={count} onChange={e => update({ count: Number(e.target.value) })}>
                {Array.from({ length: maxCardBatch }, (_, i) => <option key={i} value={i + 1}>{i + 1} 张</option>)}
              </select>
            </label>
          </div>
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
            <button className="btn primary" disabled={locked || !selected.length} onClick={save}>
              <Check />{busy === 'save' ? '保存中…' : '保存所选'}
            </button>
          </> : <>
            {!!rows.length && <button className="link" disabled={locked} onClick={() => showReview(true)}>
              原草稿 · {rows.length} 张<ChevronRight />
            </button>}
            {ready ? <button className="btn primary ml" disabled={locked || !hasSource || invalidImage || !!files.problem}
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
