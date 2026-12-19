import { useState } from 'react'
import { ChevronLeft, ChevronRight, CornerUpLeft } from 'lucide-react'
import { statusLabels } from './TopicTree'

export function ChapterNavigation({ routes, step, active, choose }) {
  if (!step) return null
  const go = s => choose(s.node, s)
  if (step.node !== active) return (
    <nav className="chapter-nav">
      <button className="link" aria-label="返回学习目录" title={step.title} onClick={() => go(step)}>
        <CornerUpLeft size={15} /> 返回「{step.node.topic}」
      </button>
    </nav>
  )
  const { steps, book } = routes.find(r => r.steps.includes(step))
  const pos = steps.indexOf(step)
  const prev = steps[pos - 1]
  const next = steps[pos + 1]
  function unit(other) {
    if (!other || other.key === step.key) return '个'
    if (step.path.length > 1 || other.path.length > 1) return '个'
    const chapter = step.title.match(/^第[^章]+章/u)?.[0]
    return chapter && other.title.startsWith(chapter) ? '节' : '章'
  }
  return (
    <nav className="chapter-nav" aria-label="按教材顺序浏览">
      <button disabled={!prev} aria-label="上一个知识点"
        title={prev && prev.title + ' · ' + prev.node.topic} onClick={() => go(prev)}>
        <ChevronLeft size={16} />上一{unit(prev)}
      </button>
      <span title={[book, step.title].filter(Boolean).join(' · ')}>{step.title}</span>
      <small title={'本章共 ' + step.total + ' 个知识点'}>第 {step.i + 1} 点</small>
      <button disabled={!next} aria-label="下一个知识点"
        title={next && next.title + ' · ' + next.node.topic} onClick={() => go(next)}>
        下一{unit(next)}<ChevronRight size={16} />
      </button>
    </nav>
  )
}

export function ChapterDetail({ group, choose, practice, material }) {
  const [references, setReferences] = useState(false)
  const nodes = [...group.nodes]
  const available = nodes.filter(n => !n.excluded && n.materials.length && n.subject)
  const byStatus = Object.entries(statusLabels).map(([status, label]) => ({
    status, label, nodes: nodes.filter(n => n.status === status && !n.excluded),
  }))
  byStatus.push({ status: 'excluded', label: '未学', nodes: nodes.filter(n => n.excluded) })
  return (
    <div className="road-main">
      <section className="road-detail">
        <small>{group.levels.slice(0, -1).join(' › ')}</small>
        <div className="road-target">
          <h3>{group.title}</h3>
          <button className="btn primary" disabled={!available.length}
            onClick={() => practice(available, group.title)}>范围练习 <ChevronRight size={16} /></button>
        </div>
        <div className="road-tabs">
          <button aria-current={!references || undefined} onClick={() => setReferences(false)}>知识点 {nodes.length}</button>
          {!!group.materials.length && <button aria-current={references || undefined}
            onClick={() => setReferences(true)}>资料 {group.materials.length}</button>}
          <small>{available.length} 个可练习</small>
        </div>
        {references ? <div className="road-bucket">
          {group.materials.map(m => <button key={m.id} onClick={() => material(m.id)}>
            {m.title}<ChevronRight size={15} />
          </button>)}
        </div> : byStatus.filter(bucket => bucket.nodes.length).map(bucket => (
          <div className="road-bucket" key={bucket.status}>
            <h4>{bucket.label} · {bucket.nodes.length}</h4>
            {bucket.nodes.map(n => <button type="button" key={n.id} data-status={n.status}
              onClick={() => choose(n, findStep(group, n))}>
              <i className="road-dot" />{n.topic}<ChevronRight size={15} />
            </button>)}
          </div>
        ))}
      </section>
    </div>
  )
}

function findStep(group, node) {
  if (group.points.has(node)) return group.points.get(node)
  const child = group.children.find(c => c.nodes?.has(node))
  if (child) return findStep(child, node)
}
