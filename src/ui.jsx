import { useEffect, useEffectEvent, useRef, useId, useState } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, action, onClose, children, wide }) {
  const ref = useRef(null)
  const heading = useId()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'modal' + (wide ? ' wide' : '')}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      {/* showModal puts the backdrop above the page's fixed edge. Give
          WebKit the same sampling target in each dialog's top layer. */}
      <div className="pwa-top-edge" aria-hidden="true" />
      <div className="modal-inner">
        <div className="modal-head">
          <h2 tabIndex={-1} id={heading}>
            {title}
          </h2>
          {action}
          {onClose && (
            <button type="button" className="iconBtn" aria-label="关闭" onClick={onClose}>
              <X />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function DiscardChanges({ cancel, discard, children }) {
  return (
    <Modal title="放弃更改？" onClose={cancel}>
      <div className="stack">
        <p>{children}</p>
        <div className="row wrap">
          <button type="button" className="btn primary" onClick={cancel}>继续编辑</button>
          <button type="button" className="btn error" onClick={discard}>放弃更改</button>
        </div>
      </div>
    </Modal>
  )
}

export function EditorModal({ hasChanges, checkChanges, onClose, ...props }) {
  const [confirming, setConfirming] = useState(false)
  const beforeUnload = useEffectEvent(event => {
    if (!hasChanges()) return
    event.preventDefault()
    event.returnValue = true
  })
  useEffect(() => {
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [])
  async function close() {
    if (checkChanges ? await checkChanges() : hasChanges()) setConfirming(true)
    else onClose()
  }
  return (
    <>
      <Modal {...props} onClose={onClose && close} />
      {confirming && (
        <DiscardChanges cancel={() => setConfirming(false)} discard={onClose}>
          关闭后，未保存的更改将会丢失。
        </DiscardChanges>
      )}
    </>
  )
}

export function time(ms) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export const masteryLabels = { mastered: '已掌握', review: '待巩固', unknown: '待评估' }
export const sourceLabels = { generate: 'AI 出题', select: 'AI 选题', bank: '题库练习' }
export const sourceName = config => config.retry ? '原题重练' : config.example ? '例题练习' :
  config.mix === 'combined' ? '合成一题' : config.mix === 'smart' ? '智能综合' :
  config.followupOf ? '补偿练习' : config.examRef ? '考卷错题练习' : config.examSources ? '参考考卷组卷' :
    config.worksheet ? '整份练习' : sourceLabels[config.source]
export const phaseLabels = { main: '主线', repair: '补练', return: '回主线' }
export const adaptiveEndLabel = ({ progress }) =>
  progress?.reason === 'mastered' ? '本轮达标' : progress?.reason === 'limit' ? '已到上限 · 待巩固' : ''
export const studyDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false })
export function sessionProgress(session) {
  const writing = session.config.worksheet && !session.submittedAt
  const count = session.items.filter(i => writing ? i.answered : i.result).length
  const complete = session.progress ? session.progress.done : !writing && count === session.config.count
  return { writing, count, complete }
}
export function sessionName({ config }) {
  const topics = config.topics || [...new Set(config.plan?.map(group => group.topic))]
  const name = config.topic || (topics.slice(0, 2).join('、') + (topics.length > 2 ? '等' : ''))
  return [config.subject, name].filter(Boolean).join(' · ') || '综合练习'
}
