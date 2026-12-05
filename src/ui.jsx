import { useEffect, useRef, useId } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, onClose, children, wide }) {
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
      <div className="modal-inner">
        <div className="modal-head">
          <h2 tabIndex={-1} id={heading}>
            {title}
          </h2>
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

export function time(ms) {
  const seconds = Math.floor(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export const masteryLabels = { mastered: '已掌握', review: '待巩固', unknown: '待评估' }
export const sourceLabels = { generate: 'AI 出题', select: 'AI 选题', bank: '题库练习' }
export const phaseLabels = { main: '主线', repair: '补练', return: '回主线' }
export const adaptiveEndLabel = ({ progress }) =>
  progress?.reason === 'mastered' ? '本轮达标' : progress?.reason === 'limit' ? '已到上限 · 待巩固' : ''
export function sessionName({ config }) {
  const topics = [...new Set(config.plan?.map(group => group.topic))]
  const name = config.topic || (topics.slice(0, 2).join('、') + (topics.length > 2 ? '等' : ''))
  return [config.subject, name].filter(Boolean).join(' · ') || '综合练习'
}
