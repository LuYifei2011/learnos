import { useEffect, useId, useRef, useState } from 'react'
import { Eye, ImagePlus, Sparkles, SquareDashed } from 'lucide-react'
import { api } from './api'
import { EditorModal } from './ui'
import { Rich } from './Rich'
import { SuggestInput } from './SuggestInput'
import { TopicInput } from './TopicInput'
import { CardPrompt } from './CardPrompt'
import { CardPicture } from './CardPicture'
import { cardKinds, cardText, cardTopicFields, cardTopicLength, cardTopicProblem, cardTopics, marker } from '../shared/cards'
import { AIActivity } from './AIActivity'
import './cardEditor.css'

export { CardPicture }

const empty = { subject: '', kind: 'basic', front: '', back: '', imageId: null, masks: [] }
const example = { front: '已知位移 $s$ 和时间 $t$，平均速度 $v={{空}}$。', back: '$\\frac{s}{t}$' }

async function readImage(file) {
  if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type))
    throw Error('请选择 PNG、JPEG、GIF 或 WebP 图片')
  if (file.size > 6 * 1024 * 1024) throw Error('每张图片最大 6 MiB')
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = dataUrl
  await image.decode().catch(() => { throw Error('图片无法显示，请换一张') })
  return { name: file.name || '图片', dataUrl }
}

// Include the last typed name even if the user goes straight to Save.
export function cardFormValue({ topics, topicDraft, ...fields }) {
  const selected = cardTopics({ topics: [...topics, topicDraft] })
  return { selected, value: { ...fields, ...cardTopicFields(selected) }, problem: cardTopicProblem(fields.subject, selected) }
}

export function CardFields({ spaceId, form, selected, suggestions = [], update, optional, problem }) {
  const id = useId()
  const { subject, topics, topicDraft } = form
  const subjects = [...suggestions.map(s => s.subject), '语文', '数学', '英语', '物理', '化学', '生物', '地理', '历史', '政治']
  const items = suggestions.filter(s => !subject.trim() || s.subject === subject.trim()).flatMap(cardTopics)
  function pick(subject, names, topicDraft = '') {
    update({ subject, topics: cardTopics({ topics: names }), topicDraft })
  }
  return (
    <div className="card-fields">
      <label className="field">学科
        <SuggestInput required={!optional || selected.length > 1} maxLength={80} items={subjects} value={subject}
          placeholder={optional && selected.length < 2 ? '自动识别' : '选择或输入'} onValueChange={subject => update({ subject })} />
      </label>
      <TopicInput {...{ id, spaceId, subject, selected, items, pick }} committed={topics} draft={topicDraft}
        edit={topicDraft => update({ topicDraft })} maxLength={cardTopicLength} purpose="制卡" />
      {problem && <small className="review" role="status">{problem}</small>}
    </div>
  )
}

export function CardEditor({ spaceId, initial, onSave, onClose, hint, suggestions, draft, ready }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(Object.entries(empty).map(([key, value]) => [key, initial?.[key] ?? value])),
    topics: cardTopics(initial), topicDraft: '',
  }))
  const original = useRef(form)
  const { value: card, selected, problem } = cardFormValue(form)
  const prompt = useRef()
  const file = useRef()
  const [image, setImage] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)
  const [suggestion, setSuggestion] = useState()
  const suggestionPanel = useRef()
  const { subject, kind, front, back, imageId, masks } = card
  const formula = kind === 'formula'
  const picture = kind === 'image'
  const hasImage = image || imageId

  useEffect(() => {
    suggestionPanel.current?.scrollIntoView({ block: 'nearest' })
  }, [suggestion])

  function update(patch) {
    setForm(current => ({ ...current, ...patch }))
    setSuggestion(null)
    setError('')
  }

  function assist() {
    run('AI 正在制卡', async () => {
      const request = ['请补全并改进这张记忆卡，保留原意和重要条件。', '卡面：' + cardText(front), '答案：' + cardText(back)].join('\n')
      const { cards } = await api('/cards/' + spaceId + '/generate', {
        subject, ...cardTopicFields(selected), request, kind, count: 1, refine: true,
      })
      setSuggestion(cards[0])
      setPreview(false)
    })
  }

  function insertBlank() {
    const input = prompt.current
    const value = front.slice(0, input.selectionStart) + marker + front.slice(input.selectionEnd)
    if (value.length > 2000) return setError('卡面最多 2000 个字符')
    input.setRangeText(marker, input.selectionStart, input.selectionEnd, 'end')
    update({ front: value })
    input.focus()
  }

  async function run(message, action) {
    if (busy) return
    setBusy(message)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  function selectImage(files) {
    if (!files.length) return
    if (files.length > 1) return setError('每张卡片只能选择一张图片')
    const chosen = files[0]
    run('读取图片中…', async () => {
      const upload = await readImage(chosen)
      setImage(previous => ({ upload, version: (previous?.version || 0) + 1 }))
      update({ imageId: null, masks: [] })
    })
  }

  function submit(e) {
    e.preventDefault()
    if (suggestion || problem) return
    run('正在保存…', async () => {
      const data = { ...card, subject: subject.trim(), front: front.trim(), back: back.trim() }
      if (!data.subject || !data.front || !data.back) throw Error('请填写学科、卡面和答案')
      if (formula && front.split(marker).length !== 2) throw Error('请在卡面放置一个 ' + marker)
      if (picture) {
        if (!hasImage || !masks.length) throw Error('请选择图片并至少框选一处要遮挡的内容')
        // Keep drafts on the device until the learner saves the card.
        if (image) data.imageId = (await api('/attachments', image.upload)).id
      } else {
        data.imageId = null
        data.masks = []
      }
      await onSave(data)
    })
  }

  return (
    <EditorModal wide title={draft ? '编辑草稿' : initial?.id ? '编辑记忆卡片' : '新建记忆卡片'}
      hasChanges={() => !!image || !!suggestion || JSON.stringify(form) !== JSON.stringify(original.current)}
      onClose={busy ? undefined : onClose}>
      <form className="card-editor stack" onSubmit={submit} onPaste={e => {
        if (!picture || !e.clipboardData.files.length) return
        e.preventDefault()
        selectImage(e.clipboardData.files)
      }}>
        {hint && <small className="muted">{hint}</small>}
        <div className="stack" inert={!!busy}>
          <div className="segment" role="group" aria-label="卡片类型">
            {Object.entries(cardKinds).map(([key, label]) =>
              <button key={key} type="button" aria-pressed={kind === key} className={kind === key ? 'current' : ''}
                onClick={() => update({ kind: key })}>{label}</button>)}
          </div>
          <CardFields {...{ spaceId, form, selected, suggestions, update, problem }} />
          <label className="field">卡面
            <textarea required rows={3} maxLength={2000} ref={prompt} value={front}
              placeholder={formula ? example.front : picture ? '图中遮挡的结构分别是什么？' : '例如，钠与水反应有什么现象？'}
              onChange={e => update({ front: e.target.value })} />
          </label>
          {formula && <div className="row wrap card-formula-tools">
            <small className="muted">用 {marker} 标出一处待补全的内容。</small>
            {!front.includes(marker) && <button type="button" className="link" onClick={insertBlank}>
              <SquareDashed />插入空位
            </button>}
            {!front && !back && <button type="button" className="link" onClick={() => update(example)}>填入示例</button>}
          </div>}
          {picture && <div className="card-picture-editor">
            <div className="row wrap">
              <input type="file" hidden ref={file} accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={e => { selectImage(e.target.files); e.target.value = '' }} />
              <button className="btn" type="button" onClick={() => file.current.click()}>
                <ImagePlus />{hasImage ? '更换图片' : '选择图片'}
              </button>
              <small className="muted">{hasImage ? '更换图片会清除当前框选。' : '也可粘贴图片，最大 6 MiB。'}</small>
            </div>
            {hasImage && <CardPicture key={imageId || image.version} imageId={imageId} previewUrl={image?.upload.dataUrl}
              masks={masks} onChange={masks => update({ masks })} />}
          </div>}
          <label className="field">答案
            <textarea required rows={3} maxLength={4000} value={back} onChange={e => update({ back: e.target.value })}
              placeholder={formula ? '只填写空位的答案，如 ' + example.back : picture ? '按框选顺序写出答案' : '翻面后对照的答案和说明'} />
          </label>
          <div className="row wrap spread card-preview-tools">
            <small className="muted">支持 Markdown 和 $公式$</small>
            <button type="button" className="link" aria-expanded={preview} onClick={() => setPreview(!preview)}>
              <Eye />{preview ? '收起预览' : '预览文字'}
            </button>
          </div>
          {preview && <section aria-label="卡片文字预览" className="card-editor-preview">
            <small>卡面</small>
            <CardPrompt card={card} revealed={false} />
            <small>答案</small>
            <Rich text={back} />
          </section>}
          {ready && !draft && !picture && <div className="card-assist row wrap">
            <button type="button" className="link" disabled={!!problem || (!front.trim() && !back.trim() && !selected.length)} onClick={assist}>
              <Sparkles />{suggestion ? '重新生成建议' : 'AI 补全与优化'}
            </button>
            <small className="muted">仅将当前学科、知识点、卡面和答案文字发给 OpenAI。</small>
          </div>}
          {suggestion && <section ref={suggestionPanel} aria-label="AI 制卡建议" className="card-editor-preview">
            <small>AI 建议 · {[suggestion.subject, cardTopics(suggestion).join('、')].filter(Boolean).join(' · ')}</small>
            <CardPrompt card={suggestion} />
            <small>建议答案</small>
            <Rich text={suggestion.back} />
            <div className="row wrap">
              <button type="button" className="btn" onClick={() => update({
                subject: suggestion.subject, topics: cardTopics(suggestion), topicDraft: '',
                front: suggestion.front, back: suggestion.back,
              })}>填入建议</button>
              <button type="button" className="quiet" onClick={() => setSuggestion(null)}>保留原文</button>
            </div>
          </section>}
        </div>
        {initial?.lastAt != null && <small className="muted">
          更改类型、卡面、答案或挖空内容后，会按新卡重新安排复习，保留原复习记录。
        </small>}
        <div className="row wrap">
          {error && <small role="alert" className="error">{error}</small>}
          <button type="submit" className="btn primary ml" disabled={!!busy || !!suggestion || !!problem}>
            {busy === 'AI 正在制卡' ? <AIActivity>{busy}</AIActivity> : busy || (draft ? '应用修改' : '保存卡片')}
          </button>
        </div>
      </form>
    </EditorModal>
  )
}
