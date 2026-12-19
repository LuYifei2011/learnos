import { useEffect, useRef } from 'react'
import { Bookmark, CornerUpLeft, GitBranch } from 'lucide-react'
import './learningPath.css'

function outcome(item) {
  if (!item.result) return '未提交'
  if (item.excluded) return '不计学情'
  if (item.independent) return '独立通过'
  if (item.result.mastery === 'review') return '待巩固'
  return '待验证'
}

export function LearningPath({ session, position, open, flag }) {
  const active = useRef(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [position])

  const groups = new Map()
  session.items.forEach((item, index) => {
    if (item.path.phase === 'repair') groups.get(item.path.origin).push(index)
    else groups.set(index, [])
  })

  function row(index) {
    const item = session.items[index]
    const current = position === index
    const verify = item.path.phase === 'return'
    return (
      <button className="path-entry" type="button" ref={current ? active : null}
        aria-current={current ? 'step' : undefined} onClick={() => open(index)}>
        <span className="path-index">{index + 1}</span>
        <span className="path-item-copy">
          {verify && <small title={item.path.focus}><CornerUpLeft /> 回测第 {item.path.origin + 1} 题</small>}
          <span>{item.title}</span>
        </span>
        {(current ? flag ?? item.flag : item.flag) && <Bookmark aria-label="已标记" />}
        <small className={item.excluded ? '' : item.independent ? 'passed' : item.result ? 'pending' : ''}>{outcome(item)}</small>
      </button>
    )
  }

  return (
    <nav className="learning-path" aria-label="学习路线">
      <strong>主线 · {session.config.topic}</strong>
      <ol>
        {[...groups].map(([index, children]) => (
          <li key={index}>
            {row(index)}
            {children.length > 0 && (
              <>
                <div className="path-label"><GitBranch />补练 · {session.items[children[0]].path.focus}</div>
                <ol>{children.map(i => <li key={i}>{row(i)}</li>)}</ol>
              </>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function PathStats({ sessions }) {
  const auto = sessions.filter(s => s.config.adaptive)
  if (!auto.length) return null
  let started = 0, tested = 0, passed = 0
  for (const session of auto) {
    const branches = new Set()
    const seen = new Set()
    for (const item of session.items) {
      const { phase, origin, focus } = item.path
      const source = session.items[origin]
      if (item.excluded || source?.excluded || source?.result?.gap?.focus !== focus) continue
      if (phase === 'repair') branches.add(origin)
      if (phase !== 'return' || !branches.has(origin) || seen.has(origin)) continue
      seen.add(origin)
      if (!item.result) continue
      tested++
      if (item.independent) passed++
    }
    started += branches.size
  }
  const completed = auto.filter(s => s.progress.done)
  return (
    <section className="path-stats">
      <h2>自动练习</h2>
      <p>本轮达标 {completed.filter(s => s.progress.reason === 'mastered').length} 组
        · 达到题量上限 {completed.filter(s => s.progress.reason === 'limit').length} 组
        · 进行中 {auto.length - completed.length} 组</p>
      <p>进入补练 {started} 次 · 已交首道回测 {tested} 次 · 其中独立通过 {passed} 次</p>
      <small>按本空间每条分支的首次主线回测统计。长期掌握还需隔日复测。</small>
    </section>
  )
}
