import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, CircleHelp, ListFilter, PencilLine, Repeat2, X } from 'lucide-react'
import { causeLabels } from '../shared/mistakeCauses'
import { retryLimit } from '../shared/study'
import { shiftDate, weekStart } from '../shared/studyDays'
import { CauseEditor, CauseSummary } from './CauseFields'
import { PracticeSelection } from './PracticeSelection'
import { api } from './api'
import { Modal, studyDate } from './ui'
import './mistakeCauses.css'

const tagged = row => !!row.attribution?.codes.length
const pending = row => !row.attribution && !!row.cause
const title = row => row.kind === 'exam' ? row.title + ' · 第 ' + row.number + ' 题' : row.title
const day = date => Number(date.slice(5, 7)) + '/' + Number(date.slice(8))
const perPage = 25

function byCause(records) {
  const groups = new Map()
  for (const row of records) {
    for (const code of row.attribution?.codes || []) {
      if (!groups.has(code)) groups.set(code, { code, rows: [], questions: new Set(), again: 0 })
      const group = groups.get(code)
      group.rows.push(row)
      group.questions.add(row.question)
      if (row.recurrences.some(r => r.code === code)) group.again++
    }
  }
  return [...groups.values()].sort((a, b) =>
    b.questions.size - a.questions.size || b.again - a.again || b.rows.length - a.rows.length)
}

function Distribution({ groups, code, choose, train }) {
  return (
    <section>
      <div className="row spread wrap">
        <h2>错因分布</h2>
        <small>点错因查看对应记录</small>
      </div>
      {groups.map(g => (
        <div className="cause-rank" key={g.code}>
          <button aria-pressed={code === g.code} onClick={() => choose(code === g.code ? '' : g.code)}>
            <span>{causeLabels[g.code]}</span>
            <span className="cause-track"><i style={{ width: g.questions.size / groups[0].questions.size * 100 + '%' }} /></span>
            <b>{g.questions.size} 题</b>
            <small className={g.again ? 'review' : ''}>{g.code === 'other' ? '仅计数' : g.again ? '复发 ' + g.again + ' 次' :
              g.questions.size > 1 ? '多题出现' : g.rows.length > 1 ? '同题反复' : '单题出现'}</small>
          </button>
          <button className="link" aria-label={causeLabels[g.code] + '专项练习'} onClick={() => train(g)}>
            专项练习<ChevronRight />
          </button>
        </div>
      ))}
    </section>
  )
}

function Weeks({ rows, today, code, select, cell }) {
  const monday = weekStart(today)
  const weeks = Array.from({ length: 6 }, (_, i) => shiftDate(monday, (i - 5) * 7))
  const subjects = new Map()
  for (const row of rows) {
    if (row.date < weeks[0] || !tagged(row)) continue
    if (!subjects.has(row.subject)) subjects.set(row.subject, Array(6).fill(0))
    subjects.get(row.subject)[weeks.findLastIndex(w => w <= row.date)]++
  }
  return (
    <section>
      <div className="row spread wrap">
        <h2>近六周 · {causeLabels[code] || '全部错因'}</h2>
        <small>每周一开始</small>
      </div>
      {subjects.size ? <>
        <div className="cause-grid">
          <small>学科</small>
          {weeks.map(w => <small key={w}>{w === monday ? '本周' : day(w)}</small>)}
          {[...subjects].map(([subject, counts]) => (
            <div key={subject}>
              <span>{subject || '未分类'}</span>
              {weeks.map((week, i) => {
                const n = counts[i]
                const active = week === cell?.week && subject === cell.subject
                return <button key={week} disabled={!n} data-level={Math.min(n, 4)} aria-pressed={active}
                  aria-label={`${subject || '未分类'} ${week} 起 ${n} 次`}
                  onClick={() => select(active ? null : { week, subject })}>{n || '–'}</button>
              })}
            </div>
          ))}
        </div>
        <small>按作答次数统计。一题选多种错因，合计只计一次。点数字回看当周错题。</small>
      </> : <p className="muted">近六周没有这类错因记录。</p>}
    </section>
  )
}

function Training({ group, close, retry, openSetup }) {
  const { code, rows } = group
  const originals = new Map()
  const topics = new Map()
  for (const row of rows) {
    if (row.itemId && !originals.has(row.question)) originals.set(row.question, row)
    if (!row.topic) continue
    const key = JSON.stringify([row.subject, row.topic])
    if (!topics.has(key)) topics.set(key, { subject: row.subject, topic: row.topic, questions: new Set() })
    topics.get(key).questions.add(row.question)
  }
  const items = [...originals.values()]
  const [ids, setIds] = useState(() => items.filter(r => !r.retry).slice(0, retryLimit).map(r => r.itemId))
  function variants(config) {
    close()
    openSetup({ ...config,
      request: (code === 'other' ? '针对所选考点' : '针对「' + causeLabels[code] + '」这一错因') +
        '设计专项练习。先检验容易出错的步骤，再换情境做变式，题面不提示错因或解法。' })
  }
  return (
    <Modal title={causeLabels[code] + ' · 专项练习'} onClose={close}>
      <div className="cause-training stack">
        {items.length > 0 && <>
          <div>
            <strong>原题重练</strong>
            <p>按题面去重，默认选中尚未独立重练答对的题，最多 {retryLimit} 题。使用本地批改。</p>
          </div>
          <div className="cause-picker">
            {items.map(r => {
              const checked = ids.includes(r.itemId)
              return <label key={r.itemId}>
                <input type="checkbox" checked={checked} disabled={!checked && ids.length >= retryLimit}
                  onChange={() => setIds(checked ? ids.filter(id => id !== r.itemId) : [...ids, r.itemId])} />
                <span>{r.title}<small>{[r.subject, r.topic, r.retry && '已重练答对'].filter(Boolean).join(' · ')}</small></span>
              </label>
            })}
          </div>
          <button className="btn primary" disabled={!ids.length} onClick={() => { close(); retry(ids) }}>
            <Repeat2 />重练所选 {ids.length} 题
          </button>
        </>}
        <div>
          <strong>AI 变式练习</strong>
          <p>可多选同一学科的考点，换情境检验同一类错误。练习要求不含私人备注。</p>
        </div>
        {topics.size > 0 ? <PracticeSelection action="设置 AI 变式练习" onConfirm={variants}
          items={[...topics.values()].map(({ subject, topic, questions }) => ({
            subject, topic, detail: questions.size + ' 道错题',
          }))} /> : <button className="btn" onClick={() => variants({
            subject: rows[0].subject, source: 'generate', count: 3,
          })}>自行指定练习考点<ChevronRight /></button>}
      </div>
    </Modal>
  )
}

function Record({ row, code, openEvidence, edit }) {
  const { cause, attribution, recurrences, retry, followUp } = row
  const previous = recurrences.filter(r => !code || r.code === code)
  return (
    <article className="cause-record">
      <div className="row wrap spread">
        <button className="cause-source" onClick={() => openEvidence(row)}>
          <small>{[row.subject, row.topic, row.kind === 'exam' ? '考卷' : row.repeat ? '原题重复' : '练习',
            studyDate.format(row.at)].filter(Boolean).join(' · ')}</small>
          <strong>{title(row)} <ArrowUpRight size={15} /></strong>
        </button>
        <button className="link" onClick={() => edit(row)}><PencilLine />
          {tagged(row) ? '编辑错因' : pending(row) ? '核对建议' : '记录错因'}
        </button>
      </div>
      <CauseSummary cause={cause} value={attribution} />
      {attribution?.note && <p>{attribution.note}</p>}
      <div className="cause-links row wrap">
        {previous.map(({ code, previous }) => (
          <button className="link" key={code} data-status="again" onClick={() => openEvidence(previous)}>
            <Repeat2 />{causeLabels[code]}复发 · 回看上次<ChevronRight />
          </button>
        ))}
        {retry && <button className="link" data-status="pass" onClick={() => openEvidence(retry)}>
          <Check />原题重练答对<ChevronRight />
        </button>}
        {followUp && <button className="link" onClick={() => openEvidence(followUp)}>
          最近同考点独立新题 · {followUp.correct ? '答对' : '有误'}<ChevronRight />
        </button>}
      </div>
    </article>
  )
}

function Records({ rows, code, cell, clear, openEvidence, edit, place, mode, change, list }) {
  const [limit, setLimit] = useState(place.limit || perPage)
  const selected = cell ? rows.filter(r => r.subject === cell.subject && weekStart(r.date) === cell.week && tagged(r)) : rows
  const filters = {
    all: ['全部', selected],
    again: ['复发', selected.filter(r => r.recurrences.some(rec => !code || rec.code === code))],
    ...(!code && !cell && {
      tagged: ['已归因', rows.filter(tagged)],
      pending: ['AI 待确认', rows.filter(pending)],
      missing: ['未归因', rows.filter(r => !tagged(r) && !pending(r))],
    }),
  }
  const active = filters[mode] ? mode : 'all'
  const visible = filters[active][1]
  return (
    <section ref={list} className="cause-records">
      <div className="row wrap spread">
        <h2>{[code && causeLabels[code], cell && (cell.subject || '未分类') + ' ' + day(cell.week) + ' 起一周',
          '错题记录'].filter(Boolean).join(' · ')}</h2>
        {(cell || code) && <button className="link" onClick={clear}><X />清除筛选</button>}
      </div>
      <div className="cause-filters" role="group" aria-label="错题记录筛选">
        {Object.entries(filters).map(([key, [name, list]]) => (
          <button key={key} aria-pressed={key === active} onClick={() => change(key)}>{name} <b>{list.length}</b></button>
        ))}
      </div>
      {!visible.length && <p className="muted" role="status">当前筛选下没有错题记录。</p>}
      {visible.slice(0, limit).map((row, i) => <Record key={row.itemId || i} {...{ row, code, edit, openEvidence }} />)}
      {limit < visible.length && <button className="btn" onClick={() => {
        place.limit = limit + perPage
        setLimit(place.limit)
      }}>加载更多</button>}
    </section>
  )
}

function Help({ close }) {
  return (
    <Modal title="统计说明" onClose={close}>
      <div className="cause-help stack">
        <p>计入答案或推导有误的练习，以及已确认考卷中的错题。跳过、暂时排除和改判正确的题目不计入。错因分析只用你确认的标签，忽略的建议放在「未归因」。</p>
        <p>错因分布统计全部时间。同一学科、相同题面的重练只算一道题。考卷按每份卷上的学科和题号区分。周表按设备所在时区统计每次作答，考卷按考试日期统计。</p>
        <p>同一学科在之后的日期，另一道新题又出现相同错因，记为一次复发。只在同一天出现、重做原题或跨学科出现都不算复发。「其他」可能包含不同原因，只计数。一道题有多种错因复发时，记录列表只数一次。</p>
        <p>原题独立答对与同考点新题的结果分开显示。新题取这次错误之后最近一次独立作答，跳过助教、自评、原题重复和未能确认独立通过的正确答案。它反映考点表现，单次答对还不能证明错因已消失。</p>
      </div>
    </Modal>
  )
}

export default function MistakeCauses({ spaceId, busy, places, placeKey, openEvidence, retry, openSetup, navigate }) {
  const [place] = useState(() => places.get(placeKey) || {})
  const [subject, setSubject] = useState(place.subject || '')
  const [code, setCode] = useState(place.code || '')
  const [cell, setCell] = useState(place.cell)
  const [mode, setMode] = useState(place.mode || 'all')
  const list = useRef(null)
  const [data, setData] = useState()
  const [error, setError] = useState('')
  const [modal, setModal] = useState()
  const [loading, setLoading] = useState(false)
  const records = data?.records
  const scoped = useMemo(() => (records || []).filter(r => !subject || r.subject === subject), [records, subject])
  const groups = useMemo(() => byCause(scoped), [scoped])
  const unconfirmed = scoped.filter(pending).length
  const selected = groups.find(g => g.code === code)
  const subjects = [...new Set(records?.map(r => r.subject).filter(Boolean))]
  function close() { setModal(null) }
  function choose(code, cell = null, name = subject, mode = 'all') {
    Object.assign(place, { code, cell, subject: name, mode, limit: perPage })
    setCode(code)
    setCell(cell)
    setSubject(name)
    setMode(mode)
  }
  function showRecords(code, cell, mode) {
    choose(code, cell, subject, mode)
    requestAnimationFrame(() => list.current?.scrollIntoView({ block: 'start' }))
  }
  async function load() {
    setLoading(true)
    setError('')
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      const next = await api('/study/' + spaceId + '/causes', { timeZone })
      if (subject && !next.records.some(r => r.subject === subject)) choose('', null, '')
      else if (code && !next.records.some(r => (!subject || r.subject === subject) && r.attribution?.codes.includes(code)))
        choose('')
      setData(next)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    places.set(placeKey, place)
    load()
  }, [spaceId])
  const ready = !!records
  useEffect(() => {
    if (!ready) return
    const remember = () => { place.scroll = window.scrollY }
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, place.scroll || 0)
      window.addEventListener('scroll', remember)
    })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', remember)
    }
  }, [ready, place])
  async function save(attribution) {
    const { itemId, revision, threadId, requestId, number, subject } = modal.edit
    if (itemId) await api('/items/' + itemId + '/attribution?summary=1', { revision, attribution })
    else await api('/assistant/' + spaceId + '/' + threadId + '/exam',
      { action: 'attribute', requestId, revision, subject, number, attribution }, 'PUT')
    await load()
  }
  return (
    <div className="cause-page report" inert={busy}>
      <div className="row spread wrap">
        <h1>错因分析与追踪</h1>
        <div className="row wrap">
          {subjects.length > 0 && <select aria-label="错因学科" value={subject}
            onChange={e => choose('', null, e.target.value)}>
            <option value="">全部学科</option>
            {subjects.map(s => <option key={s}>{s}</option>)}
          </select>}
          <button className="link" onClick={() => setModal({ help: true })}><CircleHelp />统计说明</button>
        </div>
      </div>
      {error ? <div className="row wrap" role="alert">
        <span className="error">{error}</span><button className="link" onClick={load}>重新加载</button>
      </div> : !records ? <p className="muted">正在整理错题…</p> : !records.length ?
        <section className="report-empty">
          <ListFilter size={30} />
          <div>
            <h2>还没有需要分析的错题</h2>
            <p>练习批改后或核对考卷时，可以为错题记录原因。以后在新题上遇到同类错误，就能在这里回看。</p>
            <button className="link" onClick={() => openSetup()}>新建练习<ChevronRight /></button>
          </div>
        </section> :
        <div className="cause-report" inert={loading}>
          <div className="row wrap cause-coverage">
            <span>共 {scoped.length} 条错题记录，已归因 {scoped.filter(tagged).length} 条</span>
            {!!unconfirmed && <button className="link" onClick={() => showRecords('', null, 'pending')}>
              核对 {unconfirmed} 条 AI 建议<ChevronRight />
            </button>}
          </div>
          {!groups.length ? <p className="muted">
            从下面的错题开始记录。选定错因后，就能查看分布、跨学科变化和专项练习。
          </p> :
            <div className="cause-overview">
              <Distribution {...{ groups, code, choose }} train={train => setModal({ train })} />
              <Weeks rows={selected?.rows || scoped} today={data.today} code={code} cell={cell}
                select={next => next ? showRecords(code, next) : choose(code)} />
            </div>
          }
          <Records rows={selected?.rows || scoped} key={JSON.stringify([subject, code, cell, mode])}
            {...{ code, cell, openEvidence, place, mode, list }} change={key => choose(code, cell, subject, key)}
            clear={() => choose('')} edit={edit => setModal({ edit })} />
        </div>}
      <button className="link" onClick={() => navigate('history')}>查看学习记录<ChevronRight /></button>
      {modal?.help && <Help close={close} />}
      {modal?.train && <Training group={modal.train} {...{ close, retry, openSetup }} />}
      {modal?.edit && <CauseEditor value={modal.edit.attribution} cause={modal.edit.cause} save={save} onClose={close}>
        <div className="cause-context">
          <strong>{title(modal.edit)}</strong>
          <p>{modal.edit.feedback}</p>
        </div>
      </CauseEditor>}
    </div>
  )
}
