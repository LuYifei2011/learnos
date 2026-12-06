import { ChevronLeft, ChevronRight, CornerUpLeft } from 'lucide-react'
import { shortBookTitle } from '../shared/chapters'
import { statusLabel } from './TopicTree'

// One skill can occur in multiple chapters. Keep a location for each
// occurrence, but link them all to the same learning record.
export function routeSteps(routes) {
  return routes.map(({ subject, book, chapters }) => {
    const steps = []
    const sections = chapters.map(({ title, nodes }) => {
      const key = JSON.stringify([subject, book, title])
      const items = nodes.map((node, i) => ({ node, book, title, key, i, total: nodes.length }))
      steps.push(...items)
      return { key, title, items }
    })
    return { subject, book, sections, steps }
  })
}

export function matchesStep({ title, book, node }, search) {
  return !search || [title, book, shortBookTitle(book), node.topic, node.stage, ...node.aliases]
    .some(label => label?.toLowerCase().includes(search))
}

export function locate(routes, active, cursor, search) {
  const steps = routes.flatMap(r => r.steps)
  const candidates = steps.filter(s => s.node === active && matchesStep(s, search))
  const last = cursor && steps.find(s => s.key === cursor.key && s.node.id === cursor.id)
  const current = candidates.find(s => s.key === last?.key) ||
    candidates.find(s => s.book === last?.book) ||
    candidates[0]
  return current || last
}

export function Chapters({ labels, routes, step, active, matches, search, filtered, choose, close }) {
  const outside = new Set(matches)
  function row(node, place) {
    return (
      <li key={node.id}>
        <button className="road-topic chapter-topic" data-status={node.status}
          aria-current={node === active && (!place || place === step) || undefined}
          title={node.topic + ' · ' + statusLabel(node)}
          onClick={() => { choose(node, place); close() }}>
          <i className="road-dot" aria-label={statusLabel(node)} />
          <span>{node.topic}</span>
        </button>
      </li>
    )
  }
  return (
    <div className="road-route">
      {routes.map(({ subject, book, sections }) => {
        const chapters = sections.map(({ key, title, items }) => {
          for (const s of items) outside.delete(s.node)
          const shown = items.filter(s => matches.has(s.node) && matchesStep(s, search))
          if (!shown.length) return null
          const selected = step?.key === key
          const assessed = items.filter(({ node }) => !node.excluded && node.evidence.some(
            item => !item.clue && ['correct', 'wrong', 'verify'].includes(item.outcome)
          )).length
          return (
            <li key={key}>
              <button className="road-chapter" title={title} data-selected={selected}
                aria-expanded={selected || filtered}
                onClick={() => choose(shown[0].node, shown[0])}>
                <span>{title}</span>
                <small title="有直接作答依据的知识点 / 本章已收录的知识点">已评 {assessed}/{items.length}</small>
              </button>
              {(selected || filtered) && <ul>{shown.map(s => row(s.node, s))}</ul>}
            </li>
          )
        }).filter(Boolean)
        if (!chapters.length) return null
        return (
          <div key={JSON.stringify([subject, book])}>
            {routes.length > 1 && <small title={book}>{[subject, labels.get(book) || '未指定教材'].filter(Boolean).join(' · ')}</small>}
            <ol>{chapters}</ol>
          </div>
        )
      })}
      {outside.size > 0 && (
        <div className="route-aside">
          <small>路线外知识点</small>
          <ul>{Array.from(outside, node => row(node))}</ul>
        </div>
      )}
    </div>
  )
}

export function ChapterNavigation({ routes, step, active, choose }) {
  if (!step) return null
  const go = s => choose(s.node, s)
  if (step.node !== active) return (
    <nav className="chapter-nav">
      <button className="link" aria-label="返回章节路线" title={step.title} onClick={() => go(step)}>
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
