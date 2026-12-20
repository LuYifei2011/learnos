import { useAIOverlay } from './AIOverlay'
import { AIActivity } from './AIActivity'
import { useEffect, useRef, useState } from 'react'
import { Bookmark, ChevronRight, Timer } from 'lucide-react'
import { Modal, time } from './ui'
import { api } from './api'
import { hasAnswer, needsReview } from '../shared/worksheet'
import './worksheet.css'

export function useWorksheetGeneration({ session, show, waiting }) {
  const [networkError, setNetworkError] = useState('')
  const [retrying, setRetrying] = useState(false)
  const missing = session.config.worksheet && session.items.length < session.config.count
  const path = '/practice/' + session.id
  const failed = session.generation?.status === 'failed'

  function accept({ session: next }) {
    setNetworkError('')
    show(view => {
      if (view?.session.id !== next.id || view.session.submittedAt) return view
      const { items, generation } = view.session
      if (items.length > next.items.length) return view
      if (items.length === next.items.length && generation?.status === next.generation?.status &&
          generation?.error === next.generation?.error) return view
      // Append only. In particular, a background response must never replace
      // the live item or acknowledge revisions the learner hasn't seen.
      return {
        ...view,
        session: {
          ...view.session,
          generation: next.generation,
          items: [...items, ...next.items.slice(items.length)],
        },
      }
    })
  }
  useEffect(() => {
    if (!missing || retrying || failed) return
    let active = true
    let timer
    async function refresh() {
      let delay = waiting ? 400 : 2000
      if (!document.hidden) {
        try {
          const view = await api(path + '?summary=1')
          if (active) accept(view)
        } catch (e) {
          if (active) setNetworkError(e.message)
          delay = 5000
        }
      }
      if (active) timer = setTimeout(refresh, delay)
    }
    timer = setTimeout(refresh, waiting ? 0 : 1200)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path, missing, waiting, retrying, failed])

  async function retry() {
    setRetrying(true)
    try {
      accept(await api(path + '/generate', {}))
    } catch (e) {
      setNetworkError(e.message)
    } finally {
      setRetrying(false)
    }
  }
  return {
    missing,
    retry,
    error: missing && !retrying && (networkError || (failed && (session.generation.error || '余题生成中断。'))),
  }
}

function GenerationStatus({ session, generation }) {
  return (
    <div role="status" className="worksheet-generation">
      {generation.error ? (
        <>
          <p className="error">{generation.error}</p>
          <button className="link" onClick={generation.retry}>继续出题</button>
        </>
      ) : (
        <span className="row muted">
          <AIActivity>正在出题</AIActivity> 已就绪 {session.items.length} / {session.config.count} 题
        </span>
      )}
    </div>
  )
}

export function WorksheetWait({ session, generation, target, close }) {
  useAIOverlay(!generation.error && '正在生成第 ' + (target + 1) + ' 题',
    '已就绪 ' + session.items.length + ' / ' + session.config.count + ' 题 · 计时已暂停', close)
  if (!generation.error) return null
  return (
    <Modal title={'等待第 ' + (target + 1) + ' 题'} onClose={close}>
      <div className="stack worksheet-wait">
        <GenerationStatus {...{ session, generation }} />
        <small className="muted">计时已暂停，题目就绪后自动打开。</small>
        <button className="btn" onClick={close}>取消等待</button>
      </div>
    </Modal>
  )
}

function outcome(item, submitted) {
  const { result } = item
  if (!submitted) {
    if (item.needsCapture) return ['待同步', 'review']
    if (item.missingChoice) return ['未选择', 'review']
    if (!item.answered) return ['未答', 'muted']
    if (item.uncertain) return ['不确定', 'review']
    return ['已作答', 'blue']
  }
  if (!result) return ['待批改', 'muted']
  if (item.excluded) return ['不计学情', 'muted']
  if (result.skipped) return ['未答', 'muted']
  if (result.correct === false) return ['答错', 'error']
  if (item.independent) return ['独立通过', 'mastered']
  if (result.mastery === 'review') return ['待巩固', 'review']
  if (result.correct === true) return ['答对', 'blue']
  return ['待核对', 'muted']
}

export function Worksheet({
  session, generation, state, events, position, unselected, open, close, submit, followup, original, report, reportLabel, children, busy, asking, error, grading,
}) {
  const [progress, setProgress] = useState(null)
  const selected = useRef()
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [position])
  useEffect(() => {
    if (!grading) {
      setProgress(null)
      return
    }
    let active = true
    let timer
    async function refresh() {
      try {
        const view = await api('/practice/' + session.id + '?summary=1')
        if (active && view.session.submittedAt) setProgress(view.session)
      } catch {
        // The submit response is authoritative, even if a progress request fails.
      }
      if (active) timer = setTimeout(refresh, 2500)
    }
    timer = setTimeout(refresh, 1200)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [grading, session.id])

  const { submittedAt, config, items } = busy && progress ? progress : session
  const rows = submittedAt ? items : items.map((row, i) => (i === position
    ? { ...row, ...state, missingChoice: unselected, answered: hasAnswer(state, events, !!row.partCount), needsCapture: false }
    : row))
  const count = config.count
  const elapsed = rows.reduce((total, row) => total + row.elapsed, 0)
  const missing = rows.flatMap((row, i) => row.missingChoice ? [i + 1] : [])
  const blank = rows.filter(row => !row.answered && !row.missingChoice).length
  const unsynced = rows.findIndex(row => row.needsCapture)
  const graded = rows.filter(row => row.result).length
  useAIOverlay(grading && '正在批改试卷', '已批改 ' + graded + ' / ' + count + ' 题')
  const done = graded === count
  const counted = rows.filter(row => !row.excluded)
  const passed = counted.filter(row => row.independent).length
  const review = rows.filter(needsReview).length
  const correct = counted.filter(row => row.result?.correct === true).length
  const wrong = counted.filter(row => row.result?.correct === false).length
  const skipped = counted.filter(row => row.result?.skipped).length
  const unknown = counted.length - correct - wrong - skipped
  const groups = config.plan?.flatMap(group => Array(group.count).fill(group))
  const title = done ? '整卷报告' : submittedAt ? '整卷批改' : '答题卡'
  return (
    <Modal title={title} onClose={busy ? undefined : close}>
      <section className="worksheet-report">
        <div className="row spread wrap">
          <strong aria-live="polite">
            {done && counted.length ? `独立通过 ${passed} / ${counted.length} 题` :
              submittedAt ? `已批改 ${graded} / ${count} 题` : `已作答 ${rows.length - blank} / ${count} 题`}
          </strong>
          <small className="row muted" aria-label="总用时"><Timer size={15} />{time(elapsed)}</small>
        </div>
        {done && passed < count && (
          <small className="muted">
            {[
              counted.length && '答对 ' + correct, counted.length && '答错 ' + wrong,
              unknown && '待核对 ' + unknown, skipped && '未答 ' + skipped,
              counted.length < count && '不计学情 ' + (count - counted.length),
            ].filter(Boolean).join(' · ')}
          </small>
        )}
        <ol>
          {rows.map((row, i) => {
            const [label, color] = outcome(row, submittedAt)
            const evidence = groups?.[i]?.evidence
            const details = [
              row.kind,
              evidence?.length ? '源题 ' + evidence.join('、') : config.examExpand && '拓展题',
              submittedAt && row.uncertain && '不确定',
              row.result?.assisted && '用过助教',
              row.correction?.status === 'open' && '纠错待处理',
              !row.excluded && row.result?.gap && '待验证 · ' + row.result.gap.focus,
            ].filter(Boolean)
            return (
              <li key={row.id} ref={i === position ? selected : undefined}>
                <button disabled={busy} aria-current={i === position || undefined} onClick={() => open(i)}>
                  <b>{i + 1}</b>
                  <span>
                    {row.flag && <Bookmark size={13} aria-label="已标记" />}
                    {(['smart', 'combined'].includes(config.mix) ? row.tags.join('、') : row.tags[0]) || row.title}
                    <small>{details.join(' · ')}</small>
                  </span>
                  <strong className={color}>{label}</strong>
                  <ChevronRight size={15} />
                </button>
              </li>
            )
          })}
          {Array.from({ length: count - rows.length }, (_, offset) => {
            const i = rows.length + offset
            return (
              <li key={i}>
                <button className="muted" onClick={() => open(i)} aria-label={'等待第 ' + (i + 1) + ' 题'}>
                  <b>{i + 1}</b>
                  <span>{groups?.[i]?.topic || config.topics?.[config.topicOrder?.[i]] || config.topic || '第 ' + (i + 1) + ' 题'}</span>
                  <strong>待出题</strong>
                  <ChevronRight size={15} />
                </button>
              </li>
            )
          })}
        </ol>
        {original && (config.examSources ? config.examSources.map(({ ref, title }, index) => (
          <button key={index} className="link" disabled={busy} onClick={() => original(ref)}>
            查看卷{index + 1} · {title} <ChevronRight />
          </button>
        )) : <button className="link" disabled={busy} onClick={() => original()}>查看原卷 <ChevronRight /></button>)}
        {children}
        {error && <p className="error" role="alert">{error}</p>}
        {done ? (
          <div className="row wrap">
            <button className="btn" disabled={busy} onClick={report}>返回{reportLabel}</button>
            {review > 0 && (
              <button className="btn primary ml" disabled={busy} onClick={followup}>补偿练习</button>
            )}
          </div>
        ) : (
          <>
            {generation.missing && <GenerationStatus {...{ session, generation }} />}
            {!submittedAt && !generation.missing && <small>
              {asking ? '请等助教回复后再交卷。' : unsynced >= 0
                ? '请先打开第 ' + (unsynced + 1) + ' 题，同步手写内容。'
                : (missing.length ? '第 ' + missing.join('、') + ' 题还没选择答案。' : '') +
                  (blank ? '还有 ' + blank + ' 题未作答。' : '') + '交卷后会锁定作答并统一批改。'}
            </small>}
            <div className="row wrap">
              {!submittedAt && <button className="btn" disabled={busy} onClick={close}>继续作答</button>}
              {!!submittedAt && !busy && (
                <button className="link" onClick={() => submit(true)}>用参考答案核对剩余题</button>
              )}
              <button className="btn primary ml" disabled={generation.missing || busy || asking || (!submittedAt && unsynced >= 0)}
                onClick={() => submit(false)}>
                {busy ? <AIActivity>正在批改</AIActivity> : submittedAt ? '继续批改' : '确认交卷'}
              </button>
            </div>
          </>
        )}
      </section>
    </Modal>
  )
}
