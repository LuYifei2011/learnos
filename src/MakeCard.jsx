import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { cardText } from '../shared/cards'
import { topicsOf } from '../shared/topics'
import { api } from './api'
import { Modal } from './ui'

const CardEditor = lazy(() => import('./CardEditor').then(module => ({ default: module.CardEditor })))
const AICards = lazy(() => import('./AICards'))

export function CardGenerator(props) {
  return createPortal(
    <Suspense fallback={<Modal title="AI 制卡" onClose={props.onClose}>正在准备制卡…</Modal>}>
      <AICards {...props} />
    </Suspense>, document.body
  )
}

function draft(item, correction, textOnly) {
  const notes = []
  let clipped = false
  function fit(value, max) {
    const text = (textOnly ? cardText(value) : value).trim()
    if (text.length <= max) return text
    clipped = true
    return text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
  }

  const q = item.question && { ...item.question, ...correction?.reference }
  const blocks = (q || item).blocks || []
  const content = blocks.map(block => {
    if (block.type === 'markdown' && typeof block.text === 'string') return block.text
    if (block.type === 'math' && typeof block.latex === 'string') return '$$\n' + block.latex + '\n$$'
    if (block.type === 'image' && /^\/api\/(?:assets|attachments)\/[\da-f-]{36}$/i.test(block.url))
      return '![](' + block.url + ')'
  })
  const join = parts => parts.filter(Boolean).join('\n\n').trim()
  let front = item.title
  let back
  if (q) {
    const options = (q.options || []).map((option, i) => String.fromCharCode(65 + i) + '. ' + option)
    front = join([join([q.prompt, ...content]) || item.title, ...options])
    back = join([Array.isArray(q.answer) ? q.answer.join('、') : q.answer, q.solution])
  } else {
    back = join([item.body, ...content])
  }
  const initial = {
    kind: 'basic', subject: fit(item.subject || '', 80), topic: fit(topicsOf(item)[0] || '', 200),
    front: fit(front, 2000), back: fit(back, 4000), imageId: null, masks: [],
  }
  if (correction?.status === 'open') notes.push('这道题的纠错记录仍待处理。')
  else if (correction?.reference) notes.push('已使用订正后的题干和答案。')
  if (content.includes(undefined)) notes.push('部分图示或互动内容未带入。')
  if (clipped) notes.push('内容较长，已截取部分文字。')
  if (!textOnly) notes.push(back ? '保存前请核对问题和答案。' : '请核对问题并补充答案。')
  return { initial, hint: notes.join('') }
}

export function MakeCard({ item, correction, spaceId, onSaved, onClose, ready, generate, material }) {
  const [source] = useState(() => draft(item, correction, generate && !material))
  async function save(card) {
    await api('/cards/' + spaceId, { card })
    onSaved()
  }
  if (generate) {
    const { subject, topic, front, back } = source.initial
    // A practice opens with editable text only. Never attach the student's
    // submitted response, private notes, scratchpad, feedback or chat.
    const request = material ? '' : ['根据本题提炼值得记住的知识点。', front, back && '参考答案与解析\n' + back]
      .filter(Boolean).join('\n\n')
    return <CardGenerator {...{ spaceId, onClose, onSaved, ready }} material={material ? item : undefined}
      initial={{ subject, topic, request, count: material ? 5 : 3 }}
      hint={material ? '' : '已带入题目和参考内容的文字，可自行修改或补充题图。' + source.hint} />
  }
  return (
    <Suspense fallback={<Modal title="制成记忆卡" onClose={onClose}>正在打开编辑器…</Modal>}>
      <CardEditor {...source} ready={ready} spaceId={spaceId} onSave={save} onClose={onClose} />
    </Suspense>
  )
}
