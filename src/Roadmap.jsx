import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, FileScan, GraduationCap, Maximize2, Minimize2, X } from 'lucide-react'
import { Rich } from './Rich'
import {
  topicIndex, statusLabels, statusLabel, stageLabel, subjectLabel,
  Subtopics, TopicDirectory, TopicIndex, TopicTrail,
} from './TopicTree'
import { RoadmapOverview } from './RoadmapOverview'
import { ChapterDetail, ChapterNavigation } from './ChapterRoute'
import { learningDirectory, locate, matchesStep, routeSteps } from '../shared/directory'
import { bookLabels } from '../shared/chapters'
import { searchText } from '../shared/topics'
import { defaultLimit } from '../shared/adaptive'
import { reviewQueue } from '../shared/review'
import { lessonSeed } from './lesson'
import './roadmap.css'

const statusOrder = Object.keys(statusLabels)
const shortDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short' })
const outcomeLabels = { wrong: '有误', unknown: '待核实', unstudied: '未学', verify: '待验证' }

function indexMap({ nodes, edges }) {
  const index = topicIndex(nodes)
  for (const entry of index.values()) {
    entry.from = new Map()
    entry.to = new Map()
  }
  for (const { from, to, source } of edges) {
    if (index.get(from).to.get(to) === 'material') continue
    index.get(from).to.set(to, source)
    index.get(to).from.set(from, source)
  }
  return index
}

function bookScope(nodes, book, index) {
  if (!book) return nodes
  const ids = new Set(nodes.filter((n) => n.books.includes(book)).map((n) => n.id))
  // Set iteration visits newly added IDs, including prerequisites of prerequisites.
  for (const id of ids) {
    const { from, children } = index.get(id)
    for (const prerequisite of from.keys()) ids.add(prerequisite)
    for (const child of children) if (!child.books.length) ids.add(child.id)
  }
  return nodes.filter((node) => ids.has(node.id))
}

function Reviews({ queue, choose, practice }) {
  const [open, setOpen] = useState(false)
  if (!queue.length) return null
  return (
    <section className="road-reviews" aria-label="复习建议">
      {queue.length > 1 ? (
        <button className="road-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          复习建议 · {queue.length} <ChevronDown size={14} />
        </button>
      ) : <span>复习建议</span>}
      <div>
        {(open ? queue : queue.slice(0, 1)).map(suggestion => {
          const { node, reason } = suggestion
          return (
            <div className="road-review" key={node.id} data-status={node.status}>
              <button className="road-why" onClick={() => { choose(node); setOpen(false) }} title="在地图上查看知识点">
                <i className="road-dot" />
                <strong>{[node.subject, node.topic].filter(Boolean).join(' · ')}</strong>
                <small>{reason}</small>
              </button>
              <button className="link" onClick={() => practice(node, suggestion)} aria-label={'复习 ' + node.topic}>
                复习<ArrowRight size={16} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// Keep links readable even when the library spans hundreds of chapters.
// With a single neighbor at an endpoint, extend the path one more step.
function diagramLanes(id, index, scope) {
  const byNeed = (a, b) => {
    const one = index.get(a).node
    const two = index.get(b).node
    return (
      statusOrder.indexOf(one.status) - statusOrder.indexOf(two.status) ||
      (two.evidence[0]?.at || 0) - (one.evidence[0]?.at || 0)
    )
  }
  const neighbors = (key, direction) =>
    [...index.get(key)[direction].keys()].filter((n) => scope.has(n) && n !== id).sort(byNeed)
  const before = neighbors(id, 'from')
  const after = neighbors(id, 'to')
  const lanes = [before, [id], after]
  if (!after.length && before.length === 1) lanes.unshift(neighbors(before[0], 'from'))
  if (!before.length && after.length === 1) lanes.push(neighbors(after[0], 'to'))
  return lanes.filter((lane) => lane.length)
}

const laneSize = 3
const rowHeight = 74

function Connectors({ left, right, height, index }) {
  const y = (group, i) => height / 2 + (i - (group.length - 1) / 2) * rowHeight
  return (
    <svg viewBox={`0 0 50 ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {left.map((from, i) =>
        right.map((to, j) => {
          const kind = index.get(from).to.get(to)
          const start = y(left, i)
          const end = y(right, j)
          return (
            <g key={from + ':' + to}>
              <path
                strokeDasharray={kind === 'material' ? undefined : '4 4'}
                vectorEffect="non-scaling-stroke"
                d={`M0,${start} C27,${start} 19,${end} 47,${end}`}
              />
              <path d={`M40,${end - 4} L47,${end} 40,${end + 4}`} vectorEffect="non-scaling-stroke" />
            </g>
          )
        })
      )}
    </svg>
  )
}

function Diagram({ index, scope, active, choose }) {
  const [pages, setPages] = useState({})
  const lanes = diagramLanes(active.id, index, scope)
  if (lanes.length === 1) return null
  const height = rowHeight * Math.min(laneSize, Math.max(...lanes.map((l) => l.length)))
  const visible = lanes.map((ids, i) => {
    const start = (pages[i] || 0) * laneSize
    return ids.slice(start, start + laneSize)
  })
  const selectedColumn = lanes.findIndex((l) => l.includes(active.id))
  return (
    <div className="road-graph">
      <div className="road-legend">
        <span>资料前置</span>
        <span>作答关联</span>
      </div>
      <nav className="road-lanes" aria-label="知识点关系" style={{ '--lanes-height': height / 15 + 'rem' }}>
        {visible.map((ids, i) => {
          const page = pages[i] || 0
          const total = Math.ceil(lanes[i].length / laneSize)
          const direction = i < selectedColumn ? '前置' : i > selectedColumn ? '后续' : '当前'
          const turn = (delta) => setPages({ ...pages, [i]: page + delta })
          return (
            <div className="road-lane" key={i}>
              {i > 0 && <Connectors left={visible[i - 1]} right={ids} index={index} height={height} />}
              <div className="road-column">
                {ids.map((id) => {
                  const { node } = index.get(id)
                  return (
                    <button
                      key={id}
                      className="road-stop"
                      aria-current={node === active || undefined}
                      data-status={node.status}
                      title={node.topic + ' · ' + statusLabel(node)}
                      onClick={() => choose(node)}
                      aria-label={[direction, stageLabel(node), node.topic, statusLabel(node)]
                        .filter(Boolean)
                        .join(' · ')}
                    >
                      <small>
                        <i className="road-dot" />
                        {stageLabel(node) || statusLabel(node)}
                      </small>
                      <span>{node.topic}</span>
                    </button>
                  )
                })}
              </div>
              {total > 1 && (
                <div className="road-pager">
                  <button aria-label={'上一组' + direction + '知识点'} disabled={!page} onClick={() => turn(-1)}>
                    <ChevronLeft size={16} />
                  </button>
                  {page + 1}/{total}
                  <button
                    aria-label={'下一组' + direction + '知识点'}
                    disabled={page + 1 === total}
                    onClick={() => turn(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </nav>
    </div>
  )
}

function Sources({ node, materials, sessions, resume, exam, material }) {
  const [view, setView] = useState(node.evidence.length ? 'evidence' : 'materials')
  const [limit, setLimit] = useState(5)
  if (!node.evidence.length && !node.materials.length) return null
  const rows = view === 'materials' ? materials : node.evidence
  return (
    <>
      <div className="road-tabs">
        {[
          ['evidence', '作答依据'],
          ['materials', '课标与资料'],
        ].map(
          ([key, label]) =>
            node[key].length > 0 && (
              <button
                aria-current={view === key || undefined}
                key={key}
                onClick={() => {
                  setView(key)
                  setLimit(5)
                }}
              >
                {label} {key === 'materials' ? materials.length : node.evidence.length}
              </button>
            )
        )}
      </div>
      <div className="road-sources" key={view}>
        {rows.slice(0, limit).map((item, i) => {
          let go, description, detail
          let title = item.title
          if (view === 'materials') {
            go = () => material(item.id)
            description = [item.book, item.chapter, item.type].filter(Boolean).join(' · ')
            detail = item.goal
          } else {
            const paper = item.kind === 'exam'
            const outcome = item.clue ? '疑似错因' : item.repeat ? '同题答对' :
              outcomeLabels[item.outcome] || (paper ? '答对' : '独立通过')
            if (paper) title += ' · 题号 ' + item.number
            description = [paper ? '考卷' : '练习', outcome, shortDate.format(item.at)].join(' · ')
            if (paper) go = () => exam({ threadId: item.threadId, requestId: item.requestId })
            else {
              const session = sessions.find((s) => s.id === item.sessionId)
              if (session) go = () => resume(session, item.position)
            }
            detail = item.detail
          }
          return (
            <div key={i}>
              <button className="road-source" disabled={!go} onClick={go}>
                <span>{title}</span>
                <small>{description}</small>
                {go && <ChevronRight size={15} />}
              </button>
              {detail && <Rich text={detail} />}
            </div>
          )
        })}
        {limit < rows.length && (
          <button className="link" onClick={() => setLimit(limit + 10)}>
            查看更多
          </button>
        )}
      </div>
    </>
  )
}

function MapView({ day, openSetup, openLessons, exam, places, placeKey, mapRef, ...actions }) {
  const data = day.map
  const place = places?.get(placeKey)
  const saved = place && data.nodes.some(n => (!place.subject || subjectLabel(n) === place.subject) &&
    (!place.book || n.books.includes(place.book))) ? place : null
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [subject, setSubject] = useState(saved?.subject || '')
  const [selectedBook, setBook] = useState(saved?.book || '')
  const [overview, setOverview] = useState(false)
  const [overviewId, setOverviewId] = useState('')
  const book = overview ? '' : selectedBook
  const [groupKey, setGroupKey] = useState(saved?.groupKey || '')
  const [cursor, setCursor] = useState(saved?.cursor)
  const [query, setQuery] = useState(saved?.query || '')
  const [status, setStatus] = useState(saved?.status || '')
  const [selected, setSelected] = useState(saved?.selected || '')
  const [folds, setFolds] = useState(new Map())
  const toggleRef = useRef(null)
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    if (!fullscreen) return
    function escape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      event.preventDefault()
      setFullscreen(false)
      toggleRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [fullscreen])

  async function load(body) {
    setError('')
    setPending(true)
    try {
      await day.update(body ? '/study' : '/day', body)
      if (body) {
        setStatus('')
        setFolds(new Map())
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setPending(false)
    }
  }
  const index = useMemo(() => data && indexMap(data), [data])
  const nodes = data?.nodes || []
  const subjects = new Set(nodes.map(subjectLabel))
  const inSubject = useMemo(() => subject ? nodes.filter((n) => subjectLabel(n) === subject) : nodes, [subject, nodes])
  const books = new Set(inSubject.flatMap((n) => n.books))
  const labels = bookLabels(books)
  const scope = useMemo(() => bookScope(inSubject, book, index), [inSubject, book, index])
  const routes = useMemo(() => routeSteps(inSubject, book), [inSubject, book])
  const onRoute = !overview && routes.length > 0
  const reviews = useMemo(() => reviewQueue(scope), [scope])
  const counts = { '': scope.length }
  const matches = new Set()
  const search = searchText(query.trim()).toLowerCase()
  const routeMatches = new Map()
  if (onRoute && search) {
    for (const { steps } of routes) {
      for (const s of steps) routeMatches.set(s.node, routeMatches.get(s.node) || matchesStep(s, search))
    }
  }
  let first = null
  let bestRank = Infinity
  for (const n of scope) {
    counts[n.status] = (counts[n.status] || 0) + 1
    if (status && n.status !== status) continue
    if (
      search &&
      !(routeMatches.get(n) ??
        [n.topic, n.stage, ...n.aliases, ...n.books, ...n.books.map(b => labels.get(b)), ...n.chapters].some(text => text && searchText(text).toLowerCase().includes(search)))
    )
      continue
    matches.add(n)
    const { from, to } = index.get(n.id)
    const rank = statusOrder.indexOf(n.status) * 2 + (from.size || to.size ? 0 : 1)
    if (rank < bestRank || (rank === bestRank && (n.evidence[0]?.at || 0) > (first.evidence[0]?.at || 0))) {
      first = n
      bestRank = rank
    }
  }
  const current = index?.get(selected)?.node
  const directory = learningDirectory({ routes, index, matches, labels, book, search })
  const group = !overview && directory.groups.get(groupKey)
  const start = book && onRoute && !search && !status && routes[0].steps[0].node
  const active = overview ? index?.get(overviewId)?.node : matches.has(current) ? current : start || first
  const step = onRoute && locate(routes, active, cursor, search)
  const inChapter = step && step.node === active
  const chapterMaterials = inChapter && step.materials
  useEffect(() => {
    if (!data || !places || overview) return
    if (onRoute || subject || query || status || selected) places.set(placeKey, {
      subject, book, groupKey, query, status, selected: active?.id || selected, cursor: step && { key: step.key, id: step.node.id },
    })
    else places.delete(placeKey)
  }, [data, overview, onRoute, subject, book, groupKey, query, status, selected, active, step, places, placeKey])
  function searchIndex(value) {
    setGroupKey('')
    setQuery(value)
    setFolds(new Map())
  }
  function clear() {
    searchIndex('')
    setStatus('')
    setSelected('')
  }
  function choose(node, place) {
    if (overview) {
      setOverviewId(node.id)
      return
    }
    if (!matches.has(node) || (place && !matchesStep(place, search))) clear()
    if (book && !scope.includes(node)) setBook('')
    const origin = place || step
    const nextCursor = origin && { key: origin.key, id: origin.node.id }
    if (nextCursor) setCursor(nextCursor)
    setSelected(node.id)
    setGroupKey('')
    setFolds(previous => {
      const next = new Map(previous)
      const section = directory.location(node, place || locate(routes, node, nextCursor, search))
      if (section) {
        for (const key of section.trail) next.set(key, true)
        for (let up = index.get(node.parentId); up; up = index.get(up.node.parentId)) next.set(section.key + up.node.id, true)
      }
      return next
    })
  }
  function practiceRange(nodes, title) {
    openSetup({
      subject: nodes[0].subject, source: 'generate', catalog: true,
      catalogTopics: nodes.map(n => n.topic), rangeTitle: title,
    })
  }
  async function changeParent(topicId, parentId) {
    const { map: next } = await day.update('/parent', { topicId, parentId })
    if (book && !bookScope(next.nodes, book, indexMap(next)).some(n => n.id === topicId)) setBook('')
    if (overview) setOverviewId(topicId)
    else setSelected(topicId)
    setFolds(new Map())
  }
  const family = new Set(active ? [active] : [])
  for (const node of family) for (const child of index.get(node.id).children) family.add(child)
  const trainable = [...family].filter(n => n.subject && !n.excluded && n.materials.length && scope.includes(n))
  const outside = book && active && !active.books.includes(book)
    ? scope.some(n => index.get(active.id).to.get(n.id) === 'material') ? '册外前置' : '册外关联'
    : ''
  const recent = active?.evidence.find((e) => !e.repeat && !['unknown', 'unstudied'].includes(e.outcome))
  const focus = index?.get(recent?.focusId)?.node
  const retest = active?.status === 'steady' && active.evidence
    .map((e) => index.get(e.mainId)?.node)
    .find((n) => n?.status === 'review')
  const nextTopic = retest || (active?.status === 'review' && ['verify', 'review'].includes(focus?.status) && focus)

  function practice(node, suggestion) {
    let refs = node.materials
    if (node === active && inChapter) refs = chapterMaterials
    else if (book && node.books.includes(book)) refs = refs.filter(item => item.book === book)
    const reference = refs.find((item) => item.goal) || ((book || onRoute) && refs[0])
    const basis = suggestion?.evidence ?? recent
    const clue = !node.excluded && (basis?.clue || basis?.outcome === 'wrong') && basis.detail
    const request = [
      node.stage && '按' + node.stage + '难度出题。',
      suggestion?.request,
      clue && '用新题核实这个疑点，再按作答调整难度。「' + clue.slice(0, 300) + '」',
    ]
      .filter(Boolean)
      .join('\n')
    const brief = suggestion && basis.outcome === 'correct'
    openSetup({
      source: 'generate',
      adaptive: !brief,
      count: brief ? 1 : defaultLimit,
      subject: node.subject,
      topic: node.topic,
      materialIds: reference ? [reference.id] : [],
      request,
    })
  }

  return (
    <section className="roadmap" ref={mapRef} tabIndex={-1} data-fullscreen={fullscreen || undefined} aria-label="学习地图">
      <div className="road-header">
        <h2>学习地图</h2>
        {nodes.length > 0 && (
          <div className="road-filters">
            <select
              aria-label="地图学科"
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value)
                setOverviewId('')
                setBook('')
                setCursor(null)
                clear()
              }}
            >
              <option value="">全部学科</option>
              {[...subjects].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {!overview && books.size > 0 && (
              <select
                aria-label="地图教材"
                title={book || undefined}
                value={book}
                onChange={(e) => {
                  setBook(e.target.value)
                  setCursor(null)
                  clear()
                }}
              >
                <option value="">全部教材</option>
                {[...books].map((b) => (
                  <option key={b} value={b} title={b}>{labels.get(b)}</option>
                ))}
              </select>
            )}
          </div>
        )}
        <div className="road-actions">
          <button className="link" onClick={() => exam({ new: true })}>
            <FileScan />
            分析考卷
          </button>
          {(nodes.length > 0 || fullscreen) && (
            <button ref={toggleRef} className="link" onClick={() => setFullscreen(value => !value)}>
              {fullscreen ? <Minimize2 /> : <Maximize2 />}
              {fullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}{' '}
          <button className="link" onClick={() => load()}>
            重新加载
          </button>
        </p>
      )}
      {data && !nodes.length && <p className="muted">给资料标注知识点、提交练习或记录考卷，即可查看学习地图。</p>}
      {nodes.length > 0 && (
        <>
          {!overview && <Reviews key={subject + '/' + book} queue={reviews} choose={choose} practice={practice} />}
          <div className="road-options">
            <div className="road-views" role="group" aria-label="地图视图">
              <button aria-pressed={!overview} onClick={() => setOverview(false)}>学习目录</button>
              <button aria-pressed={overview} onClick={() => setOverview(true)}>总览</button>
            </div>
            {!overview && <div className="road-statuses" aria-label="按学习状态筛选">
              {Object.entries({ '': '全部', ...statusLabels }).map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={status === key}
                  data-status={key}
                  disabled={!counts[key]}
                  onClick={() => {
                    setStatus(status === key ? '' : key)
                    searchIndex('')
                  }}
                >
                  {key && <i className="road-dot" />}
                  <span>{label}</span> {counts[key] || 0}
                </button>
              ))}
            </div>}
          </div>
          <div className="road-workspace" data-overview={overview || undefined} data-detail={Boolean(active) || undefined}>
            {overview ? <RoadmapOverview key={subject} nodes={inSubject} {...{ index, subject, active }} select={setOverviewId} /> :
            <TopicDirectory active={group || active} query={query} chapter={step?.key} search={searchIndex}>
              {close => <TopicIndex {...{ directory, step, group, active, folds, setFolds }}
                filtered={Boolean(status || search)}
                selectGroup={row => { setGroupKey(row.key); close() }}
                choose={(node, place) => { choose(node, place); close() }} />}
            </TopicDirectory>}
            {group ? <ChapterDetail key={group.key} group={group} choose={choose} practice={practiceRange} material={actions.material} /> : active ? (
              <div className="road-main">
                {onRoute && <ChapterNavigation {...{ routes, step, active, choose }} />}
                {!overview && <Diagram
                  key={JSON.stringify([subject, book, active.id])}
                  index={index}
                  scope={new Set(scope.map((n) => n.id))}
                  active={active}
                  choose={choose}
                />}
                <div className="road-detail">
                  <TopicTrail key={active.id} node={active} save={changeParent} {...{ index, choose, pending, outside }} />
                  <div className="road-target">
                    <h3>{active.topic}</h3>
                    {overview && <button className="iconBtn overview-close" aria-label="关闭知识点详情" onClick={() => setOverviewId('')}><X size={16} /></button>}
                    <div className="row wrap">
                      <button className="btn" onClick={() => openLessons(lessonSeed(active, inChapter && step))}>
                        <GraduationCap />AI 新课
                      </button>
                      <button className="btn primary" onClick={() => practice(active)}>
                        针对练习 <ArrowRight />
                      </button>
                    </div>
                  </div>
                  <div className="road-state" data-status={active.status}>
                    <i className="road-dot" />
                    <strong>{statusLabel(active)}</strong>
                    <label title="勾选后保留记录，暂不计入待巩固或待验证">
                      <input
                        type="checkbox"
                        checked={active.excluded}
                        disabled={pending}
                        onChange={(e) => {
                          setSelected(active.id)
                          load({ subject: active.subject, topic: active.topic, excluded: e.target.checked })
                        }}
                      />
                      还没学过
                    </label>
                  </div>
                  <p className="road-reason">
                    {active.status === 'review' && focus?.status === 'steady'
                      ? '「' + focus.topic + '」近期稳定，可以用新题回测「' + active.topic + '」。'
                      : active.reason}
                  </p>
                  {!active.materials.length && (
                    <p className="road-reason">
                      {active.evidence.length
                        ? '这个考点来自作答记录，未匹配到同学科资料的主知识点或别名。'
                        : '该知识点由其他考点关联，暂无直接对应的资料。'}
                    </p>
                  )}
                  {nextTopic && (
                    <button className="link road-next" onClick={() => choose(nextTopic)}>
                      {retest ? '回测' : '先验证'}「{nextTopic.topic}」<ChevronRight size={15} />
                    </button>
                  )}
                  {trainable.length > 1 && <button className="link road-next"
                    onClick={() => practiceRange(trainable, active.topic)}>连同细分知识点练习 · {trainable.length} 项 <ChevronRight size={15} /></button>}
                  <Subtopics nodes={index.get(active.id).children} book={book} choose={choose} />
                  <Sources key={'source-' + active.id + (inChapter ? step.key : '')} node={active}
                    materials={chapterMaterials || active.materials} exam={exam} {...actions} />
                </div>
              </div>
            ) : !overview && (
              <p className="road-detail">
                暂无匹配知识点{' '}
                <button className="link" onClick={clear}>
                  清除筛选
                </button>
              </p>
            )}
          </div>
        </>
      )}
      {data?.unmapped > 0 ? (
        <p className="muted">{data.unmapped} 份资料还没有知识点。可在知识库编辑资料，填写知识点或首个标签。</p>
      ) : (
        nodes.length > 0 &&
        !data.edges.length && <p className="muted">在知识库给资料添加前置知识点，就能在地图中查看连线。</p>
      )}
    </section>
  )
}

export function Roadmap(props) {
  return <MapView {...props} key={props.space.id} />
}
