import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Modal } from './ui'
import { shiftDate } from '../shared/studyDays'

const ratio = (hits, total) => total ? hits + ' / ' + total : '—'

export function StudyStrategy({ day, ready, configureAI, close }) {
  const { plan, update } = day
  const [report, setReport] = useState()
  const [working, setWorking] = useState('view')
  const [error, setError] = useState('')
  async function run(action) {
    setWorking(action)
    setError('')
    try {
      const id = action === 'clear' ? report.active.id : report?.draft?.id
      const result = await update('/day/coach', { action: 'strategy-' + action, id, today: plan.today })
      setReport(result.strategy)
    } catch (e) {
      setError(e.message)
    } finally {
      setWorking('')
    }
  }
  function generate() {
    if (ready) return run('preview')
    close()
    configureAI()
  }
  useEffect(() => { run('view') }, [])
  const draft = report?.draft
  const selected = draft || report?.active
  return (
    <Modal title="四周规划与复盘" onClose={close} wide>
      <div className="coach-editor stack">
        {report && <>
          <strong>近四周学习表现</strong>
          <div className="coach-history">
            <span>周一</span><span>计划完成</span><span>独立答对</span><span>隔日验证</span>
            {report.history.map(w => <div key={w.start}>
              <span>{w.start.slice(5)}</span>
              <span>{ratio(w.done, w.tasks)}</span>
              <span>{ratio(w.hits, w.judged)}</span>
              <span>{ratio(w.followHits, w.followTotal)}</span>
            </div>)}
          </div>
          <small>按周统计已完成的 AI 任务、全部独立新题答对数，以及完成计划练习后该考点首次跨日独立验证的答对数。分母为对应任务或可判断的题数。本周仍在进行中。</small>
          {!!report.exams.length && <>
            <strong>考前覆盖预测</strong>
            {report.exams.map(g => <div key={g.id}>
              <div className="row spread wrap">
                <span>{plan.settings.goals.find(goal => goal.id === g.id)?.name} · {g.days ? '剩 ' + g.days + ' 天' : '今天'}</span>
                <span>已覆盖 {g.covered} → 预计 {g.projected} / {g.total}</span>
              </div>
              {!!g.total && <div className="coach-coverage">
                <div style={{ width: (g.projected / g.total * 100) + '%' }} />
                <div style={{ width: (g.covered / g.total * 100) + '%' }} />
              </div>}
              <small>{g.projected < g.total ? '预计仍有 ' + (g.total - g.projected) + ' 个考点未覆盖' : g.total ? '预计可覆盖全部可练考点' : '暂无可练考点'}</small>
            </div>)}
            <small>按剩余时间一半用于摸底、每个考点一题估算。临近考试和重点优先，重叠考点共享时间。覆盖只代表做过，掌握程度另算。</small>
          </>}
          <strong>{draft ? '待确认的四周策略' : selected ? '已采用的四周策略' : '未来四周可用时间'}</strong>
          {selected && <p>{selected.review}</p>}
          {report.future.map(({ start, minutes, priority }, i) => {
            const week = selected?.weeks.find(w => w.start === start)
            const subject = priority || week?.priority
            return <div className="coach-choice" key={start}>
              <div className="row wrap spread">
                <strong>{i ? start.slice(5) : '今天'} 至 {shiftDate(start, 6).slice(5)}</strong>
                <span>{subject && subject + '优先 · '}{minutes} 分钟</span>
              </div>
              {week && <p>{week.goal}</p>}
            </div>
          })}
          <small>采用后，从下次排程起按周优先安排建议学科，AI 也会参考当周目标。已有手动安排和考试范围优先，今天的任务保持原样。生成时会向 AI 发送汇总统计、学科和薄弱考点数量，消耗 AI 额度。</small>
          <div className="row wrap">
            {draft && <>
              <button className="btn primary" disabled={!!working} onClick={() => run('accept')}>采用四周策略</button>
              <button className="btn" disabled={!!working} onClick={() => run('discard')}>放弃草案</button>
            </>}
            <button className={draft ? 'btn' : 'btn primary'} disabled={!!working}
              onClick={generate}>
              <Sparkles />{ready ? selected ? '重新规划四周' : '生成四周策略' : '连接 AI'}</button>
            {!draft && report.active && <button className="link" disabled={!!working} onClick={() => run('clear')}>停止使用策略</button>}
          </div>
        </>}
        {working && <p role="status">{working === 'preview' ? '正在分析近四周的记录…' : '正在读取规划…'}</p>}
        {error && <div className="row wrap" role="alert">
          <span className="error">{error}</span>
          <button className="link" onClick={() => run('view')}>刷新复盘</button>
        </div>}
      </div>
    </Modal>
  )
}
