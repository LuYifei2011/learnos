import { useStudyDay } from './StudyPlan'
import { WeekPlanEditor } from './StudyPlanEditor'
import { Modal } from './ui'

export function WeekPlan({ spaceId, onClose }) {
  const day = useStudyDay(spaceId)
  if (day.plan) return <WeekPlanEditor {...{ day, onClose }} />
  return (
    <Modal title="调整下周计划" onClose={onClose}>
      {day.error ? <div className="row wrap" role="alert">
        <span className="error">{day.error}</span>
        <button className="link" onClick={day.reload}>重新加载</button>
      </div> : <p className="muted">正在读取学习计划…</p>}
    </Modal>
  )
}
