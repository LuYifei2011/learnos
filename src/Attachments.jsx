import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FileText, Paperclip, X } from 'lucide-react'
import { Modal } from './ui'
import { api } from './api'
import './attachments.css'

const path = (file) => '/attachments/' + file.id
const image = (file) => file.mime.startsWith('image/')

function Preview({ file, close }) {
  const [text, setText] = useState('正在读取…')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!image(file))
      api(path(file))
        .then((data) => setText(data.text))
        .catch((e) => setError(e.message))
  }, [file])
  return (
    <Modal wide title={file.name} onClose={close}>
      {error ? (
        <p className="error">{error}</p>
      ) : image(file) ? (
        <img
          className="attachment-image"
          src={'/api' + path(file)}
          alt={file.name}
          onError={() => setError('图片载入失败')}
        />
      ) : (
        <pre className="attachment-text">{text}</pre>
      )}
    </Modal>
  )
}

export function Attachments({ attachments, remove, disabled }) {
  const [preview, setPreview] = useState()
  if (!attachments?.length) return null
  return (
    <div className="attachment-list">
      {attachments.map((file) => (
        <div className="attachment" key={file.id}>
          <button
            type="button"
            className="attachment-open"
            aria-label={'预览 ' + file.name}
            title={file.name}
            onClick={() => setPreview(file)}
          >
            {image(file) ? (
              <img src={'/api' + path(file)} alt="" loading="lazy" />
            ) : (
              <>
                <FileText size={17} />
                <span>{file.name}</span>
              </>
            )}
          </button>
          {remove && (
            <button
              type="button"
              className="attachment-remove"
              disabled={disabled}
              onClick={() => remove(file.id)}
              aria-label={'移除 ' + file.name}
              title="移除附件"
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {preview && <Preview key={preview.id} file={preview} close={() => setPreview(null)} />}
    </div>
  )
}

function dataURL(file) {
  const text = /\.(md|txt)$/i.test(file.name)
  if (file.size > (text ? 64 * 1024 : 6 * 1024 * 1024)) {
    throw Error(text ? '每份文本最大 64 KiB' : '每张图片最大 6 MiB')
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('读取附件失败'))
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(text ? file.slice(0, file.size, 'text/plain') : file)
  })
}

export function useAttachments(initial = [], disabled = false, reserved = 0) {
  const limit = 6 - reserved
  const [attachments, update] = useState(initial)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState()
  const input = useRef()
  const pending = useRef()
  useLayoutEffect(
    () => () => {
      pending.current = null
    },
    []
  )
  const setAttachments = useCallback((next) => {
    pending.current = null
    setUploading(false)
    setProblem(null)
    update(next)
  }, [])

  async function upload(files) {
    if (disabled || pending.current || !files.length) return
    if (files.length + attachments.length > limit) {
      setProblem({ message: `每次最多使用 ${limit} 个附件` })
      return
    }
    const job = Symbol()
    pending.current = job
    setUploading(true)
    setProblem(null)
    for (const [index, file] of files.entries()) {
      try {
        const dataUrl = await dataURL(file)
        if (pending.current !== job) return
        const ref = await api('/attachments', { name: file.name || '图片', dataUrl })
        if (pending.current !== job) return
        update((current) => (current.some((a) => a.id === ref.id) ? current : [...current, ref]))
      } catch (e) {
        if (pending.current !== job) return
        setProblem({ message: file.name + ' · ' + e.message, files: files.slice(index) })
        break
      }
    }
    pending.current = null
    setUploading(false)
  }

  function receive(event) {
    const files = Array.from((event.clipboardData || event.dataTransfer).files)
    if (!files.length) return
    event.preventDefault()
    upload(files)
  }

  const picker = (
    <>
      <button
        type="button"
        className="iconBtn"
        disabled={disabled || uploading}
        aria-label="添加附件"
        title="添加图片或 TXT、Markdown 文件，支持粘贴图片"
        onClick={() => input.current.click()}
      >
        <Paperclip size={18} />
      </button>
      <input
        type="file"
        ref={input}
        hidden
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md"
        onChange={(e) => {
          upload(Array.from(e.target.files))
          e.target.value = ''
        }}
      />
    </>
  )
  const previews = (
    <>
      <Attachments
        attachments={attachments}
        disabled={disabled || uploading}
        remove={(id) => update((files) => files.filter((f) => f.id !== id))}
      />
      {uploading && (
        <small role="status" className="muted">
          正在上传附件…
        </small>
      )}
      {problem && (
        <div role="alert" className="attachment-error">
          <small className="error">{problem.message}</small>
          {problem.files && (
            <button className="link" type="button" disabled={disabled} onClick={() => upload(problem.files)}>
              重试
            </button>
          )}
          <button className="iconBtn" type="button" aria-label="关闭附件提示" onClick={() => setProblem(null)}>
            <X />
          </button>
        </div>
      )}
    </>
  )
  return {
    attachments, setAttachments, uploading, upload, problem, full: attachments.length >= limit,
    onPaste: receive, onDrop: receive, picker, previews,
  }
}
