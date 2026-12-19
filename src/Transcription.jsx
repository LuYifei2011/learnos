import { useRef, useState } from 'react'
import { api } from './api'
import { Modal } from './ui'

export function Transcription({ image, itemId, close }) {
  const [format, setFormat] = useState('text')
  const [result, setResult] = useState({})
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const field = useRef(null)
  const text = result[format]
  async function recognize() {
    if (busy) return
    setBusy(true)
    setStatus('')
    try {
      const response = await api('/items/' + itemId + '/transcribe', { image, format })
      setResult({ ...result, [format]: response.text })
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('已复制')
    } catch {
      if (!field.current) return
      field.current.focus()
      field.current.select()
      setStatus('已选中全文，请使用系统复制。')
    }
  }
  return <Modal title="识别手写" onClose={close}>
    <div className="stack">
      <img src={image} className="transcript-preview" alt="待识别的手写选区" />
      <div className="segment">
        {Object.entries({ text: '纯文字', markdown: 'Markdown', latex: 'LaTeX' }).map(([id, title]) =>
          <button key={id} type="button" className={format === id ? 'current' : ''} aria-pressed={format === id}
            disabled={busy} onClick={() => { setFormat(id); setStatus('') }}>{title}</button>)}
      </div>
      {text === undefined ? <>
        <small>只将这张选区图片发给 AI。识别结果可编辑，关闭后不保留。</small>
        <button className="btn primary" disabled={busy} onClick={recognize}>{busy ? '正在识别…' : '开始识别'}</button>
      </> : <>
        <textarea aria-label="手写识别结果" rows="7" value={text} onChange={e => {
          setResult({ ...result, [format]: e.target.value })
          setStatus('')
        }} />
        <button className="btn primary" disabled={!text} onClick={copy}>复制结果</button>
      </>}
      {status && <small role="status">{status}</small>}
    </div>
  </Modal>
}
