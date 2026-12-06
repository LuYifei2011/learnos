import { ArrowUpRight } from 'lucide-react'

const studyLabels = {
  mistakes: '相关错题',
  unfinished: '未完成练习',
  exams: '已确认考卷',
  review: '待复习知识点',
}
const formatDate = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' })

export function StudyResults({ study, busy, open }) {
  const { kind, items, total, offset } = study
  const title = studyLabels[kind]
  function row(item) {
    const labels = [item.space, item.subject, item.number && `第 ${item.number} 题`, item.unstudied && '已标为未学',
      kind === 'unfinished' && `已提交 ${item.submitted} / ${item.count} 题`,
      kind === 'exams' && `${item.count} 题 · ${item.wrong} 道错题`, item.topic !== item.title && item.topic,
      item.at && formatDate.format(new Date(item.at))].filter(Boolean)
    const contents = (
      <>
        <span>
          <strong>{item.title}</strong>
          <small>{labels.join(' · ')}</small>
          {item.detail && <span className="study-detail">{item.detail}</span>}
          {item.evidence && <small>作答依据 · {item.evidence}</small>}
        </span>
        {item.target && <ArrowUpRight size={16} aria-hidden="true" />}
      </>
    )
    return <li key={item.key}>{item.target
      ? <button type="button" disabled={busy} onClick={() => open(item)}>{contents}</button>
      : <div>{contents}</div>}</li>
  }
  return (
    <section className="study-results" aria-label={title}>
      <h3>{title}<small>{items.length && items.length < total ? `第 ${offset + 1}–${offset + items.length} 项，共 ${total} 项` : `${total} 项`}</small></h3>
      {items.length ? <ul>{items.slice(0, 3).map(row)}</ul> : <p>{total ? '本页没有更多记录。' : '所选范围内没有匹配记录。'}</p>}
      {items.length > 3 && <details>
        <summary>其余 {items.length - 3} 项</summary>
        <ul>{items.slice(3).map(row)}</ul>
      </details>}
    </section>
  )
}

export function ProgressResult({ progress, busy, apply }) {
  const { selector, excluded, state, items, coverage } = progress
  const action = excluded ? '标为未学' : '恢复纳入复习'
  return (
    <section className="study-results" aria-label="学习进度提案">
      <h3>{coverage ? [coverage.subject, coverage.book].filter(Boolean).join(' · ') || '学习进度' :
        [selector.subject, selector.book, selector.chapter || selector.topic].filter(Boolean).join(' · ')}</h3>
      {coverage && <>
        <p>{coverage.chapters.length === 1 ? coverage.chapters[0] :
          `从「${coverage.chapters[0]}」到「${coverage.chapters.at(-1)}」`}</p>
        {coverage.chapters.length > 1 && <details><summary>核对 {coverage.chapters.length} 个章节</summary>
          <ol>{coverage.chapters.map(title => <li key={title}>{title}</li>)}</ol>
        </details>}
      </>}
      <p>{action} · {items.length} 个知识点。同一知识点出现在多章时共用这项设置。</p>
      <details open={items.length <= 8}>
        <summary>核对知识点</summary>
        <ul>{items.map(item => <li key={item.id}>{[item.subject, item.topic].filter(Boolean).join(' · ')}{item.shared && '（也出现在其他章节）'}</li>)}</ul>
      </details>
      {state === 'applied' ? <p role="status">已更新个人学习地图</p> :
        <button type="button" className="btn" disabled={busy} onClick={apply}>确认{action}</button>}
    </section>
  )
}
