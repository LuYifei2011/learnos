import { answerLabel, slotLabel } from '../shared/answerSlots'
import { useAIOverlay } from './AIOverlay'
import { AIActivity } from './AIActivity'
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, memo } from 'react'
import { flushSync } from 'react-dom'
import {
  Timer,
  Pause,
  Play,
  Plus,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ArrowRight,
  ArrowUp,
  Check,
  X,
  CircleCheck,
  CornerDownLeft,
  CloudCheck,
  CloudOff,
  RefreshCw,
  Grid3X3,
  Layers,
  MessageSquareWarning,
  Bookmark,
  PencilLine,
  Sparkles,
  Lightbulb,
  BookOpen,
  Route,
  History,
  NotebookPen,
  Maximize2,
  Minimize2,
  Columns2,
  Columns3,
  Rows2,
  PanelLeft,
  PanelRight,
  Download,
  Scan,
  FileText,
} from 'lucide-react'
import { Rich } from './Rich'
import { Ink } from './Ink'
import { Blanks } from './Blanks'
import { blankPrompt } from './blankPrompt'
import { stepScore } from './PartReview'
import { OptionNote } from './OptionNote'
import { QuestionCorrection } from './QuestionCorrection'
import { draftBook, pageLabel } from '../shared/ink'
import { MakeCard, CardGenerator } from './MakeCard'
import { CauseEditor, CauseSummary } from './CauseFields'
import { Modal, time, sourceName, masteryLabels, adaptiveEndLabel, phaseLabels } from './ui'
import { LearningPath } from './LearningPath'
import { useWorksheetGeneration, Worksheet, WorksheetWait } from './Worksheet'
import { mainGoal, repairGoal } from '../shared/adaptive'
import { isMistake } from '../shared/study'
import { hasAnswer, hasInk, missingChoice } from '../shared/worksheet'
import { api, requestId } from './api'
import { Attachments } from './Attachments'
import { ReferencePicker, useDraftReferences } from './DraftReferences'
import { OriginalSheet, isCurrentSelection, RegionPreview, restoreSelection } from './DraftRegion'
import { QuestionExcerpt } from './QuestionExcerpt'
import { QuestionReading, measureChoices } from './QuestionReading'
import { useQuestionZoom } from './useQuestionZoom'
import { compactPractice, Divider, SplitSettings, useStacked, useTriple } from './PracticeSplit'
import { DraftWindow } from './DraftWindow'
import { deskLayout, initialPracticeLayout } from './practiceScene'
import { PracticeDesk } from './PracticeDesk'
import { usePracticeScene, useTutorDraft } from './usePracticeScene'
import { flushNativeInk } from './useNativeInk'
import { useDraft } from './useDraft'
import { usePracticeKeys, primaryShortcut, primaryModifier, primaryAriaShortcut } from './usePracticeKeys'
import './practiceFeedback.css'

const Content = memo(Rich)
const modes = new Map()
export function registerAnswer(mode, component) {
  modes.set(mode, component)
}
const answerText = (value) => (typeof value === 'string' ? value : JSON.stringify(value))

function DraftDownload({ draft, children, notify }) {
  const bridge = window.webkit?.messageHandlers?.learnOS
  if (bridge) {
    return (
      <button className="btn" onClick={() => {
        bridge.postMessage({ action: 'export', json: draft.exportDraft() }).catch(e => notify(e.message))
      }}>
        {children}
      </button>
    )
  }
  return (
    <a className="btn" download="draft.json"
      href={'data:application/json;charset=utf-8,' + encodeURIComponent(draft.exportDraft())}>
      {children}
    </a>
  )
}

function Choices({ q, value, onChange, onSubmit, submitTitle, readOnly, result, showNotes = true }) {
  const multi = q.mode === 'multiple'
  const list = useRef(null)
  useLayoutEffect(() => {
    const options = list.current
    options.style.removeProperty('--choice-width')
    if (
      q.options.some((label) => label.trim().includes('\n')) ||
      options.querySelector('.option > .rich :is(img, table, pre, ul, ol, blockquote, .katex-display)')
    )
      return

    // Measure the rendered labels, including the letter and reserved checkmark
    // space. CSS can then reflow the grid as the divider moves.
    const measure = () => measureChoices(options)
    // Set the grid before the first paint. A column change inside the
    // observer callback would also resize the parent handwriting surface.
    measure()
    let frame
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(options.querySelector('.option-letter'))
    document.fonts.addEventListener('loadingdone', measure)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [q.options])
  return (
    <div className="options" ref={list}>
      {q.options.map((label, index) => {
        const code = String.fromCharCode(65 + index)
        const selected = value.includes(code)
        const correct = result && q.answer?.includes(code)
        const wrong = selected && !correct && result?.correct === false
        const Marker = wrong ? X : Check
        const note = showNotes && !correct && result?.optionNotes?.find((n) => n.code === code)
        function select() {
          if (multi) onChange(selected ? value.filter((s) => s !== code) : [...value, code])
          else if (!selected) onChange(code)
        }
        return (
          <button
            key={code}
            type="button"
            disabled={readOnly}
            aria-pressed={selected}
            className={
              'option' +
              (note ? ' has-note' : '') +
              (selected ? ' selected' : '') +
              (correct ? ' correct' : wrong ? ' wrong' : '')
            }
            onClick={select}
            onDoubleClick={q.mode === 'single' && !readOnly ? onSubmit : undefined}
            title={q.mode === 'single' && !readOnly ? submitTitle || '双击提交' : undefined}
          >
            <span className={'option-letter' + (multi ? ' square' : '')}>{code}</span>
            <Content text={label} />
            {(selected || correct) && (
              <Marker
                className="answer-check"
                size={17}
                role={correct || wrong ? 'img' : undefined}
                aria-label={correct ? (selected ? '选对' : '正确选项，未选') : wrong ? '错选' : undefined}
              />
            )}
            {note && <OptionNote note={note} label={label} />}
          </button>
        )
      })}
    </div>
  )
}
registerAnswer('single', Choices)
registerAnswer('multiple', Choices)
registerAnswer('blanks', Blanks)
registerAnswer('ink', ({ openDraft, readOnly }) => (
  <button className="btn" onClick={openDraft}>
    <NotebookPen />
    {readOnly ? '查看我的作答' : '在草稿纸上作答'}
  </button>
))
function TextAnswer({ value, onChange, readOnly }) {
  return (
    <div className="stack">
      <textarea
        aria-label="作答"
        readOnly={readOnly}
        rows="6"
        placeholder="写下你的答案，也可以在草稿纸上作答…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <details>
          <summary>查看排版</summary>
          <Content text={value} />
        </details>
      )}
    </div>
  )
}

function QuestionSources({ item }) {
  const { references, position } = item
  if (!Array.isArray(references)) return null
  if (!references.length)
    return <small className="muted question-sources">第 {position + 1} 题出题时未提供知识库资料。</small>
  return (
    <details className="question-sources">
      <summary>第 {position + 1} 题的出题资料 · {references.length} 份</summary>
      <small className="muted">出题时向 AI 提供了以下知识库资料，实际引用情况未知。</small>
      <ul>
        {references.map(({ id, title, manual }) => (
          <li key={id}>
            <span>{title}</span>
            <small className="muted">{manual ? '手动指定' : '自动匹配'}</small>
          </li>
        ))}
      </ul>
    </details>
  )
}

function BoardLinks({ order, board, open }) {
  if (!board?.length) return null
  const pages = [...new Set(board.map((mark) => mark.page))].sort((a, b) => a - b)
  return (
    <div className="row wrap board-links">
      {pages.map((page) => (
        <button className="link" key={page} onClick={() => open(page)}>
          <NotebookPen size={15} />
          查看{pageLabel(order, page)}板书
        </button>
      ))}
    </div>
  )
}

function DraftToggle({ attach, setAttach, disabled }) {
  const [tip, setTip] = useState('')
  const wrap = useRef()
  const touch = useRef(false)
  useEffect(() => {
    if (!tip) return
    if (disabled) return setTip('')
    const hide = () => setTip('')
    const outside = e => { if (!wrap.current.contains(e.target)) hide() }
    function dismiss(e) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      hide()
    }
    const timer = tip === 'touch' ? setTimeout(hide, 4200) : undefined
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', dismiss)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', dismiss)
    }
  }, [tip, disabled])
  return (
    <span ref={wrap}
      onPointerEnter={e => { if (e.pointerType === 'mouse') setTip('hover') }}
      onPointerLeave={() => { if (tip === 'hover') setTip('') }}
    >
      <button
        type="button"
        className="attach"
        aria-pressed={attach}
        aria-describedby="share-draft"
        disabled={disabled}
        onFocus={e => { if (e.target.matches(':focus-visible')) setTip('focus') }}
        onBlur={() => setTip('')}
        onPointerDown={e => { touch.current = e.pointerType !== 'mouse' }}
        onClick={() => {
          if (touch.current) setTip(attach ? '' : 'touch')
          touch.current = false
          setAttach(!attach)
        }}
      >
        {attach ? <Check /> : <NotebookPen />}
        附带草稿
      </button>
      <small id="share-draft" role="tooltip" className="share-draft" data-mode={tip} hidden={!tip}>
        提问时发送各页草稿的最新全图、题面圈画和手写答案，AI 可在草稿上板书。
      </small>
    </span>
  )
}

function Tutor({ bottom, separate, notes, pin, insert, showOriginal, order, item, scene, active, send, sending, busy, attach, setAttach, inputRef, openBoard, composer, region, clearRegion }) {
  const { message, setMessage, files } = composer
  const locked = busy || sending || files.uploading
  const lastShown = useRef()
  const prompts = [
    [Lightbulb, '给我一点提示'],
    [BookOpen, '这道题考查哪些知识点？'],
    [Route, attach ? '在草稿上讲解思路' : '这道题还有哪些解法？'],
  ]
  useLayoutEffect(() => {
    const latest = sending || item.chat.at(-1)?.requestId
    if (!active || !latest || latest === lastShown.current) return
    const restore = !lastShown.current && scene?.chat?.latest === latest
    bottom.current.scrollTop = restore ? scene.chat.top : bottom.current.scrollHeight
    lastShown.current = latest
  }, [item.chat, sending, active, scene])
  function rememberChat(e) {
    const latest = item.chat.at(-1)?.requestId
    if (scene && active && !sending && latest && e.currentTarget.clientHeight) {
      const { scrollTop, scrollHeight, clientHeight } = e.currentTarget
      // At the end, follow new content and any change in the keyboard height.
      const chat = scrollHeight - clientHeight - scrollTop > 4 ? { latest, top: scrollTop } : undefined
      if (scene.chat?.top !== chat?.top || scene.chat?.latest !== chat?.latest) scene.save({ chat })
    }
  }
  function ask(text = message) {
    if (locked) return
    if (region && !text.trim()) text = '请帮我检查框选的这一步。'
    if (!text.trim()) {
      if (!files.attachments.length) return
      text = '请结合附件回答。'
    }
    setMessage(text)
    send(text, attach, files.attachments, () => {
      setMessage('')
      files.setAttachments([])
    })
  }
  const messages = <>
    {!item.chat.length && !sending && (
      <div className="welcome">
        <img src="/tutor.webp" alt="" />
        <h2>你好，我是 AI 助教</h2>
        <p>遇到难题，我们一起想想。</p>
        {!region && !message && !files.attachments.length && (
          <div className="suggestions">
            {prompts.map(([Icon, label]) => (
              <button key={label} disabled={locked} onClick={() => ask(label)}>
                <Icon />
                {label}
                <ChevronRight />
              </button>
            ))}
          </div>
        )}
      </div>
    )}
    {item.chat.map((pair) => (
      <div className="message-pair" key={pair.requestId}>
        <div className="message">
          {pair.draftSelection && <button type="button" className="original-link" onClick={() => showOriginal(pair)}>
            定位原稿{pair.draftNumber ? ' · 第 ' + pair.draftNumber + ' 页' : ''}
          </button>}
          {pair.message}
          <Attachments attachments={pair.attachments} />
        </div>
        <Content text={pair.reply} />
        <div className="reply-notes">
          <button type="button" aria-pressed={notes.pin?.source === pair.requestId} onClick={() => pin(pair.requestId)}>
            {notes.pin?.source === pair.requestId ? '取消固定' : '固定提示'}
          </button>
          <button type="button" onClick={() => insert(pair)}>插入参考层</button>
        </div>
        <BoardLinks order={order} board={pair.board} open={(page) => openBoard(pair.requestId, page)} />
      </div>
    ))}
    {sending && (
      <div className="message-pair">
        <div className="message">
          {message}
          <Attachments attachments={files.attachments} />
        </div>
        <small role="status"><AIActivity>助教正在思考</AIActivity></small>
      </div>
    )}
  </>
  return (
    <>
      <div className="chat-scroll" ref={bottom} onScroll={rememberChat}>
        {separate ? <div className="question-zoom-frame">
          <div className="question-zoom-plane" data-zoom="1">{messages}</div>
        </div> : messages}
      </div>
      <form
        className="composer"
        onPaste={files.onPaste}
        onDrop={files.onDrop}
        onDragOver={(e) => e.preventDefault()}
        onSubmit={(e) => {
          e.preventDefault()
          ask()
        }}
      >
        {region && <RegionPreview order={order} region={region} onRemove={sending ? undefined : clearRegion} />}
        {!sending && files.previews}
        <textarea
          ref={inputRef}
          value={sending ? '' : message}
          disabled={sending}
          rows="2"
          placeholder="问问 AI 助教…"
          aria-label="提问"
          maxLength={8000}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              ask()
            }
          }}
        />
        <div className="row spread tutor-actions">
          <div className="row">
            {files.picker}
            <DraftToggle {...{ attach, setAttach }} disabled={sending || !active || !!region} />
          </div>
          <button
            className="send"
            aria-label="发送问题"
            disabled={locked || (!region && !message.trim() && !files.attachments.length)}
          >
            <ArrowUp />
          </button>
        </div>
      </form>
    </>
  )
}

function PathFeedback({ item, session }) {
  const { progress, items } = session
  const { gap } = item.result
  const current = item.position + 1 === items.length
  if (!current && !gap) return null
  const next = progress.next
  return (
    <div className="path-feedback">
      {gap && (
        <>
          <strong>待验证 · {gap.focus}</strong>
          <Content text={gap.evidence} />
        </>
      )}
      {current && (
        <div>
          {progress.done ? (
            <>
              <strong>{adaptiveEndLabel(session)}</strong> · 共 {items.length} 题
              {progress.reason === 'limit' && (
                <p>
                  {progress.unresolved.length
                    ? '还需回主线验证 ' + progress.unresolved.map((g) => g.focus).join('、')
                    : '主线尚未连续独立答对 ' + mainGoal + ' 题。'}
                </p>
              )}
            </>
          ) : next.phase === 'repair' ? (
            <>接下来补练{gap?.focus === next.focus ? '这个知识点' : '「' + next.focus + '」'}，再回主线验证。</>
          ) : next.phase === 'return' ? (
            <>回到「{session.config.topic}」，换一道题检验能否用上「{next.focus}」。</>
          ) : (
            <>继续主线 · 连续独立答对 {progress.streak} / {mainGoal} 题</>
          )}
        </div>
      )}
    </div>
  )
}

function feedbackSummary(item, worksheet) {
  const { result, question, state } = item
  const verdict = result.skipped
    ? (worksheet ? '未作答' : '还不会')
    : result.correct === null ? '待核对答案' : result.correct ? '答案正确' : '答案有误'
  const choices = []
  if (question.mode === 'single' || question.mode === 'multiple') {
    if (state.answer.length) choices.push('你的答案 ' + [state.answer].flat().join('、'))
    if (question.answer?.length) choices.push((item.correction ? '参考答案 ' : '正确答案 ') + [question.answer].flat().join('、'))
  }
  return { verdict, choices, mastery: masteryLabels[result.mastery] }
}

function CauseFeedback({ item, edit }) {
  const { attribution, result: { cause } } = item
  const saved = attribution?.codes.length > 0
  const suggested = !attribution && cause
  return (
    <div className="row wrap">
      <CauseSummary cause={cause} value={attribution} />
      <button className="link" aria-haspopup="dialog" onClick={edit}>
        <PencilLine />{saved ? '编辑错因' : suggested ? '核对错因' : '记录错因'}
      </button>
    </div>
  )
}

const stepLabels = { correct: '正确', error: '独立错误', carried: '沿用错值，方法正确', blank: '未作答', unclear: '待核实' }

function StepReview({ item, openSetup }) {
  const { rubric, result } = item
  const written = item.question.mode === 'text'
  const steps = rubric.map((s, i) => ({ ...s, ...result.steps?.[i] }))
  const first = steps.find(s => s.status === 'error')
  const mistakes = [...new Set(steps.filter(s => s.status === 'error').map(s => s.topic))]
  function practiceErrors() {
    openSetup({
      subject: item.subject, source: 'generate', count: mistakes.length,
      ...(mistakes.length === 1 ? { topic: mistakes[0] } : { topics: mistakes, mix: 'balanced' }),
      request: '逐点换情境检验出错的步骤，每题只考主考点，不在题面透露解法。',
    })
  }
  const parts = [...new Set(steps.map(s => s.part))]
  return <details className="step-review" open={written || !!result.steps}>
    <summary>{written ? '分步批改 · ' + stepScore(steps) : '考点与判断依据'}</summary>
    {!result.steps && <p className="muted">{written ? '缺少分步批改结果，可用 AI 复核作答过程。' :
      '仅凭选项无法确认每个考点的掌握情况。'}</p>}
    {parts.map(part => {
      const rows = steps.filter(s => s.part === part)
      return <div key={part}>
        {written && <div className="row wrap">
          <strong>第 {part} 问 · {stepScore(rows)}</strong>
          {item.question.partCount && result.steps &&
            <button type="button" className="link" onClick={e => e.currentTarget.closest('.question-scroll')
              .querySelector('[data-part="' + part + '"]').scrollIntoView({ block: 'start' })}>查看本问作答</button>}
        </div>}
        {rows.map(s => <div key={s.id}>
          <div className="row wrap">
            <b>{s.slot && slotLabel(s) + ' · '}{s.topic}</b>
            <span className={s.status === 'error' ? 'review' : s.status === 'correct' || s.from ? 'mastered' : 'muted'}>
              {s === first ? '首个错误' : stepLabels[s.status] || '待核实'}
              {s.from && '（来自' + slotLabel(rubric[s.from - 1]) + ' · ' + rubric[s.from - 1].topic + '）'}
            </span>
            {written && <small>{stepScore([s])}</small>}
          </div>
          {s.evidence && <Content text={s.evidence} />}
          <details><summary>{written ? '评分依据' : '考查内容'}</summary><Content text={s.criterion} /></details>
        </div>)}
      </div>
    })}
    {!item.excluded && mistakes.length > 0 &&
      <button type="button" className="link" onClick={practiceErrors}>逐点补练 · {mistakes.length} 个出错考点<ArrowRight /></button>}
  </details>
}

function Feedback({ item, session, summary, review, self, retry, correct, editCause, makeCard, ready, openBoard, openAnnotations, openSetup }) {
  const { question: q, result: r } = item
  const { order } = draftBook(item.events)
  const pages = [...new Set(r.annotations?.map((a) => a.page))].sort((a, b) => a - b)
  return (
    <section className="feedback">
      <div className="feedback-summary">
        <div className="row wrap">
          <strong>{summary.verdict}</strong>
          <span className={r.mastery}>{summary.mastery}</span>
          {!r.skipped && (
            <small>
              {r.method === 'ai' ? 'AI 批改' : r.method === 'manual' ? '人工订正' : '参考答案核对'}
              {item.state.uncertain && ' · 提交时不确定'}
              {r.self && ' · 自评'}
              {r.assisted && ' · 用过助教'}
              {session.progress && !session.items[item.position].independent && r.mastery === 'mastered' && ' · 未计入连对'}
            </small>
          )}
        </div>
        {item.correction && <button className={item.excluded ? 'quiet review' : 'link'} onClick={correct}>
          <MessageSquareWarning />{item.correction.category} · {item.correction.status === 'open' ? '待处理' : '已解决'}
          {item.excluded && ' · 不计学情'}<ChevronRight />
        </button>}
        {!!summary.choices.length && (
          <div className="choice-comparison">
            {summary.choices.map((text) => <span key={text}>{text}</span>)}
          </div>
        )}
      </div>
      <Content text={r.feedback} />
      {item.rubric && !r.skipped && <StepReview item={item} openSetup={openSetup} />}
      {isMistake(item) && <CauseFeedback item={item} edit={editCause} />}
      {session.progress && !item.excluded && <PathFeedback item={item} session={session} />}
      <BoardLinks order={order} board={r.board} open={(page) => openBoard('grade', page)} />
      {!r.board?.length && (pages.length > 0 || !!r.work?.length) && (
        <div className="row wrap">
          {!!r.work?.length && (
            <button className="link" onClick={() => openAnnotations()}>
              查看解题步骤
            </button>
          )}
          {pages.map((page) => (
            <button className="link" key={page} onClick={() => openAnnotations(page)}>
              {pageLabel(order, page)} · {r.annotations.filter((a) => a.page === page).length} 条批注
            </button>
          ))}
        </div>
      )}
      {!summary.choices.length && !!q.answer?.length && (
        <div className={q.options?.length ? 'row' : ''}>
          <strong>参考答案</strong>
          <Content text={Array.isArray(q.answer) ? q.answer.join('、') : q.answer} />
        </div>
      )}
      {q.solution && (
        <details open={r.method !== 'ai'}>
          <summary>参考解析</summary>
          <Content text={q.solution} />
        </details>
      )}
      <div className="row wrap">
        <button className="link" onClick={retry}>
          <RefreshCw />
          {item.correction?.reference ? '重练订正版' : '重练本题'}
        </button>
        {!r.skipped && (
          <button className="link" onClick={review}>
            <Sparkles />
            AI 复评
          </button>
        )}
        <button className="link" onClick={correct}><MessageSquareWarning />题目纠错</button>
        <button className="link" aria-haspopup="dialog" onClick={() => makeCard('card')}><Layers />制成记忆卡</button>
        {ready && <button className="link" aria-haspopup="dialog" onClick={() => makeCard('aiCards')}><Sparkles />AI 制卡</button>}
      </div>
      {item.canSelfAssess && (
        <div className="row wrap">
          <span>我的自评</span>
          <button className="btn" onClick={() => self('mastered')}>
            已掌握
          </button>
          <button className="btn" onClick={() => self('review')}>
            待巩固
          </button>
        </div>
      )}
    </section>
  )
}

function Timeline({ item }) {
  const location = page => answerLabel(item.question, page)
  const names = {
    start: '开始作答',
    recover: '恢复本机进度',
    submit: '整份交卷',
    grade: '批改',
    correction: '题目纠错',
    self: '自评',
    answer: '作答',
    handwritten: '切换作答方式',
    values: '操作组件',
    pause: '暂停',
    resume: '继续练习',
    flag: '调整标记',
    stroke: '笔迹',
    transform: '变换选区',
    undo: '撤销',
    redo: '重做',
    clear: '清空',
    page: '换页',
  }
  const { order } = draftBook(item.events)
  const list = [...item.timeline, ...item.chat, ...item.events].sort((a, b) => a.at - b.at)
  const [limit, setLimit] = useState(120)
  return (
    <div className="timeline">
      {list.slice(0, limit).map((entry, i) => (
        <div key={i}>
          <time>{new Date(entry.at).toLocaleString('zh-CN', { hour12: false })}</time>
          {entry.layer === 'question' && '题面 · '}
          {entry.layer === 'draft' && pageLabel(order, entry.page) + ' · '}
          {entry.layer === 'blank' && location(entry.page) + ' · '}
          {entry.message ? '助教提问' : names[entry.type]} {entry.result && masteryLabels[entry.result.mastery]}
          {entry.type === 'correction' && <small>
            {entry.category} {{ report: '记录问题', review: 'AI 核查', resolve: '已处理', restore: '撤回纠错' }[entry.action]}
            {entry.excluded && ' · 不计学情'}
          </small>}
          {entry.type === 'answer' && <small>{answerText(entry.patch.answer)}</small>}
          {entry.type === 'handwritten' && (
            <small>
              {entry.patch.handwritten.length
                ? entry.patch.handwritten.map(location).join('、') + '手写'
                : '全部键入'}
            </small>
          )}
          {entry.type === 'uncertain' && (entry.patch.uncertain ? '勾选不确定' : '取消不确定')}
          {entry.message && <small>{entry.message}</small>}
          {entry.message && <Attachments attachments={entry.attachments} />}
        </div>
      ))}
      {list.length > limit && (
        <button className="btn" onClick={() => setLimit(limit + 120)}>
          更多记录
        </button>
      )}
    </div>
  )
}

function LayoutSwitch({ mode, change, stacked, wide }) {
  return (
    <div className="layout-switch" role="group" aria-label="练习布局">
      {[
        ['question', PanelLeft, '题目全屏'],
        wide ? ['split', Columns3, '三栏'] : stacked ? ['split', Rows2, '上下分栏'] : ['split', Columns2, '左右分栏'],
        ['draft', PanelRight, '草稿纸全屏'],
      ].map(([value, Icon, label]) => (
        <button key={value} type="button" title={label} aria-label={label} aria-pressed={mode === value}
          onClick={() => change(value)}>
          <Icon /><span>{label}</span>
        </button>
      ))}
    </div>
  )
}

function Clock({ duration, target }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((v) => v + 1), 500)
    return () => clearInterval(id)
  }, [])
  const elapsed = duration()
  return (
    <div className={'clock' + (target && elapsed > target * 1000 ? ' overtime' : '')}>
      <Timer />
      {time(elapsed)}
      {target > 0 && ' / ' + time(target * 1000)}
    </div>
  )
}

// Advance past completed items, creating a new one only after grading.
// Once every question has been opened, revisit any that were skipped.
function nextUnanswered(session, position) {
  const { items, config } = session
  if (session.progress) {
    if (session.progress.done) return -1
    return items.at(-1).result ? items.length : items.length - 1
  }
  for (let i = 1; i < config.count; i++) {
    const index = (position + i) % config.count
    if (!items[index]?.result) return index
  }
  return -1
}

export function Practice({
  item,
  session,
  show,
  provider,
  configureAI,
  openCorrection,
  setup,
  openSetup,
  resume,
  report,
  reportLabel,
  followup,
  exam,
  showWorksheet,
  worksheetError,
  completeSession,
  justSubmitted,
  previousCorrect,
  busy,
  notify,
  beforeLeave,
  run,
  blocking,
  menuOpen,
  focus,
  setFocus,
  scene,
}) {
  const { position, question: q, result } = item
  const { config, items, progress } = session
  const worksheet = config.worksheet
  const submitted = worksheet && !!session.submittedAt
  const pendingGrade = submitted && items.some(row => !row.result)
  const repairing = item.path?.phase === 'repair'
  const [original, showOriginal] = useState()
  const [cardCrop, setCardCrop] = useState()
  const [modal, setModal] = useState(showWorksheet ? 'sheet' : openCorrection ? 'correction' : '')
  const [target, setTarget] = useState(null)
  const waiting = modal === 'wait'
  const generation = useWorksheetGeneration({ session, show, waiting })
  const [submitError, setSubmitError] = useState(worksheetError)
  const [initial] = useState(() => initialPracticeLayout(session, scene))
  const [mode, setMode] = useState(initial.questionExpanded ? 'question' : initial.expanded ? initial.tab : 'split')
  const [panes, setPanes] = useState(initial.panes)
  const [compact, setCompact] = useState(compactPractice.matches)
  const separate = !!panes.separate && !compact && mode === 'split'
  const desk = panes.desk ?? deskLayout()
  const setDesk = useCallback(change => setPanes(prev => {
    const next = change(prev.desk ?? deskLayout())
    return prev.desk === next ? prev : { ...prev, desk: next }
  }), [])
  const raiseDesk = useCallback(name => setDesk(prev => prev.front === name ? prev : { ...prev, front: name }), [setDesk])
  const stacked = useStacked(panes.direction)
  const wide = useTriple(panes.direction)
  const triple = wide && mode === 'split'
  const questionExpanded = mode === 'question'
  const expanded = mode === 'draft' || mode === 'chat'
  const [tab, setTab] = useState(initial.tab)
  const [mobileSide, setMobileSide] = useState(compactPractice.matches && (expanded || (!questionExpanded && initial.mobileSide)))
  useEffect(() => {
    const reset = () => {
      setCompact(compactPractice.matches)
      setMobileSide(compactPractice.matches && expanded)
    }
    compactPractice.addEventListener('change', reset)
    return () => compactPractice.removeEventListener('change', reset)
  }, [expanded])
  const [drawing, setDrawing] = useState(false)
  async function toggleDrawing() {
    if (bridge) {
      try { await flushNativeInk() } catch (error) { return notify(error.message) }
    }
    setDrawing(!drawing)
  }
  const [showNotes, setShowNotes] = useState(true)
  const [questionReplay, setQuestionReplay] = useState(false)
  const [inkSlot, setInkSlot] = useState(null)
  const [floating, setFloating] = useState(initial.floating)
  const [front, setFront] = useState(initial.front)
  const [questionFloating, setQuestionFloating] = useState(initial.questionFloating)
  const [questionFront, setQuestionFront] = useState(initial.questionFront)
  const bridge = window.webkit?.messageHandlers?.learnOSInk
  const canFloat = !bridge || !!window.learnOSInstantInk
  const desktop = mode === 'draft' && canFloat
  const windows = questionExpanded
    ? { floating: canFloat, state: questionFloating, setState: setQuestionFloating, front: questionFront, setFront: setQuestionFront }
    : { floating: desktop, state: floating, setState: setFloating, front, setFront }
  const chatVisible = separate ? desk.chat : windows.floating ? windows.state.chat : !questionExpanded && (triple || tab === 'chat')
  const draftVisible = separate ? desk.draft : questionExpanded ? canFloat && questionFloating.draft : triple || tab === 'draft'
  function toggleWindow(name) {
    windows.setFront(name)
    windows.setState(previous => ({ ...previous, [name]: !previous[name] }))
  }
  async function changeLayout(next, direction) {
    if (next === mode && !direction) return
    // Commit the last mark against the old question geometry before it moves.
    if (bridge) {
      try { await flushNativeInk() } catch (error) { return notify(error.message) }
    }
    if (direction === 'resetDesk') {
      setDesk(() => deskLayout())
      setModal('')
      return
    }
    if (['separate', 'inline', 'stem'].includes(direction)) {
      draftRef.current.flush()
      questionRef.current.flush()
      boards.current.forEach(board => board?.flush())
      setPanes(prev => ({
        ...prev, separate: direction === 'separate', inStem: direction === 'stem', direction: prev.direction === 'triple' ? 'auto' : prev.direction,
      }))
      setMode('split')
      setMobileSide(false)
      setModal('')
      return
    }
    if (direction === 'hand' || direction === 'pairParts') {
      const key = direction === 'hand' ? 'leftHanded' : 'pairParts'
      setPanes(previous => ({ ...previous, [key]: !previous[key] }))
      return
    }
    if (direction) {
      setPanes(previous => ({ ...previous, direction }))
      setModal('')
      return
    }
    setMode(next)
    const side = next === 'draft' || next === 'chat'
    if (side) setTab(next)
    setMobileSide(compactPractice.matches && (side || (next === 'split' && expanded)))
  }
  const [operation, setOperation] = useState('')
  const [asking, setAsking] = useState(false)
  const [attach, setAttach] = useState(!!scene?.attach)
  const composer = useTutorDraft(scene, asking)
  const [region, setRegion] = useState(null)
  function chooseRegion(value) {
    setRegion(value)
    if (scene) {
      const { image, ...metadata } = value ?? {}
      scene.save({ selection: value ? metadata : undefined, request: undefined })
    }
  }
  const tutorInput = useRef()
  const [failed, setFailed] = useState(false)
  const [recoveryError, setRecoveryError] = useState('')
  const draft = useDraft(item, blocking || !!modal, submitted)
  const { state, status, events, update } = draft
  const { order } = useMemo(() => draftBook(events), [events])
  const notes = useDraftReferences(session, item, events, notify)
  const [reference, insert] = useState()
  const draftRef = useRef()
  const questionRef = useRef()
  const boards = useRef([])
  const handwritten = state.handwritten ?? []
  const sheet = useRef()
  const card = useRef()
  const chatPanel = useRef()
  const responsePanel = separate ? card : sheet
  const cardZoom = useQuestionZoom(card, item.id, 'answer', !!result, separate)
  const chatZoom = useQuestionZoom(chatPanel, item.id, 'chat', false, separate)
  const paperZoom = useQuestionZoom(
    sheet, item.id, separate ? 'paper' : mode === 'split' && stacked ? 'stacked' : mode, !!result, !bridge || !!window.learnOSQuestionZoom
  )
  const { visualZoom, setZoom, resetZoom } = paperZoom
  usePracticeScene(scene, sheet, draft.ready, {
    separate,
    session, tab, mobileSide, expanded, attach, floating, front, questionExpanded, questionFloating, questionFront, panes, stacked,
  })
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (!draft.ready || restored.current || !scene?.selection || draft.recovery) return
    restored.current = true
    const previous = restoreSelection(scene.selection, events)
    setRegion(previous)
    if (!previous) {
      scene.save({ selection: undefined })
      notify('草稿已变化，请重新框选要问的步骤。')
    }
  }, [draft.ready, draft.recovery, scene])
  const request = useRef()
  const readOnly = !!result || submitted
  const summary = result && feedbackSummary(item, worksheet)
  const localGrading = config.localGrading || !provider.ready
  const inkProps = {
    events, onEvent: (e, edit) => update({}, e, edit), readOnly,
    native: bridge && draft.ready && !draft.recovery && {
      bridge, item: item.id, drawings: draft.drawings, notify, hidden: menuOpen || blocking || !!modal || state.paused,
    },
  }
  const latest = position + 1 === items.length
  const last = position + 1 === config.count || (latest && progress?.done)
  const nextIndex = justSubmitted || last ? nextUnanswered(session, position) : position + 1
  const [recentSuccess, setRecentSuccess] = useState(previousCorrect)
  useEffect(() => {
    if (!recentSuccess) return
    const timer = setTimeout(() => setRecentSuccess(false), 1800)
    return () => clearTimeout(timer)
  }, [recentSuccess])
  const Answer = q.partCount ? Blanks : modes.get(q.mode) || TextAnswer
  // Keep the complete prompt for history, zoomed draft references and AI.
  // Only move prompts next to their pads when every generated number matches.
  const parts = q.partCount ? q.prompt.split(/\n\n(?=（\d+）)/) : []
  const numbered = parts.length === q.partCount + 1 && parts.every((s, i) => !i || s.startsWith('（' + i + '）'))
  const [hiddenMarks, setHiddenMarks] = useState({})
  const inlinePrompts = useMemo(() => {
    if (q.mode === 'blanks') {
      const text = blankPrompt(q.prompt, state.answer.map((_, i) => i + 1))
      return text && [text]
    }
    if (numbered && q.answerSlots) return parts.slice(1).map((text, i) =>
      blankPrompt(text, q.answerSlots.filter(s => s.part === i + 1 && s.blank).map(s => s.slot)))
  }, [q, numbered])
  const canInline = !!inlinePrompts?.some(Boolean)
  const inStem = !separate && canInline && panes.inStem
  const embedded = inStem && !q.partCount
  const split =
    !inStem && (Answer === Choices || q.mode === 'blanks') &&
    q.blocks?.length === 1 &&
    ['graph', 'image', 'svg'].includes(q.blocks[0].type)
  const answer = (
    <Answer
      showNotes={showNotes && !questionReplay}
      q={q}
      result={result}
      value={state.answer}
      onChange={(answer) => update({ answer })}
      onSubmit={() => worksheet ? next() : submit()}
      submitTitle={worksheet ? (last ? '双击查看答题卡' : '双击保存并进入下一题') : undefined}
      readOnly={readOnly}
      {...(Answer === Blanks && {
        ...inkProps,
        rubric: item.rubric,
        inlinePrompts: inStem ? inlinePrompts : null,
        changePlacement: canInline ? () => changeLayout('split', inStem ? 'inline' : 'stem') : null,
        writingMode: panes.writingMode ?? 'smart',
        setWritingMode: writingMode => setPanes(prev => ({ ...prev, writingMode })),
        hidden: hiddenMarks, setHidden: setHiddenMarks,
        partPrompts: numbered ? parts.slice(1) : undefined,
        pairParts: panes.pairParts,
        boards,
        handwritten,
        local: localGrading,
        onMode: (handwritten) => update({ handwritten }),
      })}
      openDraft={() => openTab('draft')}
    />
  )
  function openTab(name) {
    if (separate) {
      setDesk(prev => ({ ...prev, [name]: true, front: prev.detached.includes(name) ? name : prev.front }))
      return
    }
    if (windows.floating && (questionExpanded || name === 'chat')) {
      windows.setFront(name)
      windows.setState(previous => ({ ...previous, [name]: true }))
      return
    }
    if (mode !== 'split') return changeLayout(name)
    setTab(name)
    if (compactPractice.matches) setMobileSide(true)
  }
  function openBoard(source, page) {
    openTab('draft')
    draftRef.current.showBoard(source, page)
  }
  function askFromDraft(selection, prompt) {
    if (asking) return notify('请等助教回答后再追问。')
    // Focus while the tap still has permission to open a mobile keyboard.
    flushSync(() => {
      chooseRegion(selection ?? null)
      if (prompt) composer.setMessage(text => text.trim() ? (text + '\n' + prompt).slice(0, 8000) : prompt)
      setAttach(true)
      openTab('chat')
    })
    tutorInput.current?.focus()
  }
  const savedFrames = useRef(items[position].needsCapture ? null : item)
  const latestDraft = useRef()
  useLayoutEffect(() => {
    latestDraft.current = draft
    beforeLeave.current = async () => {
      if (bridge) await flushNativeInk()
      draftRef.current.flush()
      questionRef.current.flush()
      boards.current.forEach((board) => board?.flush())
      draft.stop()
      const revision = await draft.flush()
      if (worksheet && !readOnly && !config.localGrading && !draft.recovery) {
        const { state, events } = latestDraft.current
        const saved = savedFrames.current
        const changed = !saved || saved.events !== events ||
          ['answer', 'values', 'handwritten'].some(field => saved.state[field] !== state[field])
        if (changed && (hasInk(state, events) || events.some(e => e.type === 'stroke' && e.layer !== 'blank'))) {
          const captures = await capture()
          await api('/items/' + item.id + '/captures', { revision, captures }, 'PUT')
          savedFrames.current = { state, events }
        }
      }
      return revision
    }
    return () => {
      beforeLeave.current = null
    }
  })
  useEffect(() => {
    if (result && draft.ready) {
      responsePanel.current.querySelector('.feedback-summary').scrollIntoView({ block: 'nearest' })
    }
  }, [result, draft.ready])
  const ready =
    draft.ready && !state.paused && !draft.recovery && !blocking && !modal && !menuOpen && !mobileSide && !expanded
  const prepared = useRef(false)
  const prepareNext = config.prefetch && config.source === 'generate' && provider.ready &&
    draft.ready && !draft.recovery && !blocking && !state.paused && !state.uncertain &&
    !item.excluded && !readOnly && !last && position + 1 === items.length
  useEffect(() => {
    if (!prepareNext || prepared.current) return
    function prepare() {
      if (prepared.current || document.hidden || !navigator.onLine) return
      prepared.current = true
      // Best effort only. Opening the next question also works without a prepared candidate.
      api('/practice/' + session.id + '/prepare', { itemId: item.id }).catch(() => {})
    }
    const timer = setTimeout(prepare, 750)
    document.addEventListener('visibilitychange', prepare)
    window.addEventListener('online', prepare)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', prepare)
      window.removeEventListener('online', prepare)
    }
  }, [prepareNext, session.id, item.id])
  const focusedOnce = useRef(false)
  useEffect(() => {
    if (!ready || readOnly || focusedOnce.current) return
    focusedOnce.current = true
    if (matchMedia('(pointer: fine)').matches) {
      const first = Array.from(responsePanel.current.querySelectorAll('.blank-answer')).find((el) => !el.value)
      first?.focus({ preventScroll: true })
    }
  }, [ready, readOnly])
  useEffect(() => {
    const close = (e) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (mode !== 'split') changeLayout('split')
      else if (drawing) toggleDrawing()
      else if (mobileSide) setMobileSide(false)
      else setFocus(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [mode, drawing, mobileSide])
  async function capture(includePaper = true) {
    const photos = []
    for (const board of boards.current.filter(Boolean)) {
      for (const frame of await board.capture()) photos.push({ layer: 'blank', ...frame })
    }
    if (!includePaper) return photos
    for (const [layer, ref] of [
      ['question', questionRef],
      ['draft', draftRef],
    ]) {
      for (const frame of await ref.current.capture()) photos.push({ layer, ...frame })
    }
    return photos
  }
  function act(type, fn) {
    if (busy) return
    setOperation(type)
    run(fn).finally(() => setOperation(''))
  }
  async function send(message, includeDraft, attachments, done) {
    if (!provider.ready) return configureAI()
    if (asking || busy) return
    setAsking(true)
    let response
    await run(async () => {
      if (region && !isCurrentSelection(region, latestDraft.current.events))
        throw new Error('这页草稿已变动，请重新框选，或移除选区后提问。')
      const draftPage = includeDraft ? (region?.page ?? draftRef.current.page) : undefined
      // run() flushes the current buffers and saves the attempt before calling us.
      const captures = includeDraft ? await capture() : []
      const key = JSON.stringify([
        message,
        includeDraft,
        draftPage,
        region && [region.page, region.count, region.at, region.left, region.top, region.width, region.height],
        attachments.map((file) => file.id),
        captures.map(({ layer, page, at }) => [layer, page, at]),
      ])
      if (request.current?.key !== key) request.current = { key, id: requestId() }
      // Freeze the evidence only for capture. The learner can keep writing while the tutor replies.
      scene?.save({ request: request.current.id })
      response = api('/items/' + item.id + '/chat', {
        draftSelection: region ?? undefined,
        requestId: request.current.id,
        message,
        attachments,
        includeDraft,
        draftPage,
        captures,
      })
    })
    try {
      if (!response) return
      const chat = await response
      request.current = null
      show((view) => (view?.item.id === item.id ? { ...view, item: { ...view.item, chat } } : view))
      // An answer may arrive after the learner left this exercise. Do not
      // recreate its bookmark or replace a different exercise's draft.
      if (tutorInput.current) chooseRegion(null)
      done()
    } catch (e) {
      notify(e.message)
    } finally {
      setAsking(false)
    }
  }
  const unselected = missingChoice(q.mode, state.answer)
  async function submit(local = localGrading, confirmed = false) {
    if (asking) return notify('助教还在回答，稍后即可提交批改。')
    if (result && !provider.ready) return configureAI()
    if (bridge) {
      try { await flushNativeInk() } catch (error) { return notify(error.message) }
    }
    if (q.partCount && !hasAnswer(state, latestDraft.current.events, true))
      return notify('请至少在一问的正式作答区写下答案。草稿纸供各问共用。')
    if (!handwritten.length && !hasAnswer(state, latestDraft.current.events))
      return notify(unselected ? '还没选择答案，请先选择选项。' : '请先作答，或在草稿纸上写下答案。')
    if (!result && unselected && !confirmed) return setModal({ type: 'unselected', local })
    act(local ? 'local' : 'grade', async () => {
      notify('')
      let graded
      try {
        const revision = await draft.flush()
        const captures = await capture(!local)
        const empty = handwritten.find((n) => !captures.some((c) => c.layer === 'blank' && c.page === n))
        if (empty && !q.partCount) return notify('第 ' + empty + ' 空没有笔迹，请写下答案或切回键盘。')
        graded = await api('/items/' + item.id + '/grade', {
          local,
          revision,
          regrade: !!result,
          captures: local ? [] : captures,
        })
      } catch (e) {
        setFailed(true)
        throw e
      }
      const { correct, mastery } = graded.item.result
      if (
        (item.rubric && item.question.mode === 'text') || config.example || graded.item.correction || result || !correct || mastery !== 'mastered' || graded.item.state.uncertain ||
        graded.session.progress?.reason === 'limit' || graded.session.items[position].independent === false
      ) {
        show({ ...graded, justSubmitted: !result || justSubmitted })
        return
      }
      const index = nextUnanswered(graded.session, position)
      setOperation(index < 0 ? 'complete' : graded.session.items[index] ? 'opening' : 'correct')
      try {
        if (index < 0) await completeSession(graded.session)
        else {
          const next = await api('/practice/' + session.id + '/open', { position: index })
          show({ ...next, previousCorrect: true })
        }
      } catch (e) {
        // The grade already committed. Retry opening the next item, never grading again.
        show({ ...graded, justSubmitted: true })
        notify('本题已保存。' + e.message)
      }
    })
  }
  function skipAdaptive() {
    act('skip', async () => {
      const revision = await draft.flush()
      show({ ...(await api('/items/' + item.id + '/grade', { revision, skip: true })), justSubmitted: true })
    })
  }
  function self(mastery) {
    run(async () =>
      show({ ...(await api('/items/' + item.id + '/self', { mastery, revision: item.revision })), justSubmitted })
    )
  }
  function correct() {
    if (asking) return notify('助教还在回答，请稍后再纠错。')
    run(() => setModal('correction'))
  }
  async function saveCorrection(input) {
    const revision = await draft.flush()
    const review = input.action === 'review'
    const captures = review ? await capture() : undefined
    const view = await api('/items/' + item.id + '/correction', { ...input, revision, captures })
    show({ ...view, justSubmitted, openCorrection: review })
    if (input.action === 'restore') notify('已撤回纠错')
    else if (!result && input.action === 'report') notify('问题已保存，可在学习记录中继续处理')
  }
  function editCause() {
    if (asking) return notify('助教还在回答，请稍后再记录错因。')
    run(() => setModal('cause'))
  }
  async function saveAttribution(attribution) {
    const revision = await draft.flush()
    const view = await api('/items/' + item.id + '/attribution', { revision, attribution })
    show({ ...view, justSubmitted })
  }
  function retry() {
    run(async () => {
      try {
        const view = await api('/items/' + item.id + '/retry', { recovery: draft.recovery })
        if (draft.recovery) await draft.acceptServer()
        show(view)
      } catch (e) {
        if (draft.recovery) setRecoveryError(e.message)
        else throw e
      }
    })
  }
  function open(position) {
    if (worksheet && !items[position]) {
      setTarget(position)
      setModal('wait')
      return
    }
    setModal('')
    if (!worksheet && !items[position]) {
      setOperation('advance')
      resume(session, position).finally(() => setOperation(''))
    } else resume(session, position)
  }
  const move = waiting && !!items[target] && !blocking && !draft.recovery
  useEffect(() => {
    if (move) open(target)
  }, [move, target])
  async function submitWorksheet(local) {
    if (busy || asking || generation.missing) return
    setSubmitError('')
    let started = false
    const path = '/practice/' + session.id
    await run(async () => {
      started = true
      const revision = await draft.flush()
      const revisions = items.map((row, i) => i === position ? revision : row.revision)
      let response
      try {
        if (!local && !config.localGrading) setOperation('worksheet')
        response = await api(path + '/submit', { local, revisions })
      } catch (e) {
        // If the connection dropped after the server locked the sheet, resume
        // from the committed state rather than allowing edits to a submitted copy.
        setSubmitError(e.message)
        const latest = await api(path).catch(() => null)
        if (!latest) return
        response = { ...latest, error: e.message }
      }
      show({ ...response, showWorksheet: true, worksheetError: response.error })
      setSubmitError(response.error)
    })
    setOperation('')
    if (!started) setModal('')
  }
  function next() {
    if (worksheet && (pendingGrade || last)) setModal('sheet')
    else if (nextIndex >= 0) open(nextIndex)
    else report()
  }
  const onPrimary = worksheet || result ? next : () => submit()
  usePracticeKeys({ sheet: responsePanel, enabled: ready && !asking, onPrimary, readOnly })
  const nextPhase = items[nextIndex]?.path?.phase ?? progress?.next?.phase
  const worksheetEnd = pendingGrade ? '继续批改' : submitted ? '整卷报告' : '交卷'
  function primaryLabel() {
    if (worksheet) return last || pendingGrade ? worksheetEnd : '下一题'
    if (!result) return failed ? '重试提交' : '提交答案'
    if (nextIndex < 0) return session.diagnosticGoalId ? '查看考试进度' : '返回' + reportLabel
    if (nextIndex !== position + 1) return '继续未答题'
    if (nextPhase === 'repair') return repairing ? '继续补练' : '开始补练'
    return nextPhase === 'return' ? '回主线验证' : '下一题'
  }
  const actionLabel = primaryLabel()
  const topicTitle = (repairing && item.path.focus) || (worksheet && item.tags[0]) || config.topic || item.tags[0] || item.title
  const plainEnter = readOnly || q.mode === 'blanks'
  const showSuccess = (recentSuccess && status !== 'pending') || ['correct', 'opening', 'complete'].includes(operation)
  useAIOverlay({
    grade: '正在批改答案',
    advance: '正在准备下一题',
    correct: '正在准备下一题',
    skip: '正在准备解析',
  }[operation])
  const progressLabel = { grade: '正在批改', local: '正在核对', advance: '准备下题', correct: '准备下题', opening: '准备下题', skip: '准备解析' }[operation]
  const sideTabs = triple ? (
    <div className="side-tabs three-head">
      {['draft', 'chat'].map(name => <div key={name}>
        {name === 'draft' ? <NotebookPen /> : <Sparkles />}
        {name === 'draft' ? '草稿纸' : 'AI 助教'}
        <button className="iconBtn ml" aria-label={name === 'draft' ? '展开面板' : '助教全屏'}
          onClick={() => changeLayout(name)}><Maximize2 /></button>
      </div>)}
    </div>
  ) : (
    <div className="side-tabs">
      {desktop ? (
        <button className={floating.question ? 'current' : ''} aria-pressed={floating.question}
          onClick={() => toggleWindow('question')}><FileText />题目</button>
      ) : (
        <button className={draftVisible ? 'current' : ''} aria-pressed={questionExpanded ? draftVisible : undefined}
          onClick={() => questionExpanded && canFloat ? toggleWindow('draft') : openTab('draft')}>
          <NotebookPen />
          草稿纸{events.some((e) => e.layer === 'draft') && <span className="dot" />}
        </button>
      )}
      <button className={chatVisible ? 'current' : ''} aria-pressed={windows.floating ? chatVisible : undefined}
        onClick={() => windows.floating ? toggleWindow('chat') : openTab('chat')}>
        <Sparkles />
        AI 助教{item.chat.length > 0 && <span className="dot" />}
      </button>
      {questionExpanded || mode === 'draft' ? (
        <LayoutSwitch mode={mode} change={changeLayout} stacked={stacked} wide={wide} />
      ) : (
        <button className="iconBtn ml"
          aria-label={expanded ? '收起面板' : '展开面板'}
          title={expanded ? '返回分栏' : tab === 'draft' ? '草稿纸全屏' : '助教全屏'}
          onClick={() => changeLayout(expanded ? 'split' : tab)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      )}
    </div>
  )
  const feedback = <>
    {result && (
      <Feedback
        openSetup={openSetup}
        item={item}
        session={session}
        summary={summary}
        review={() => submit(false)}
        self={self}
        retry={retry}
        correct={correct}
        editCause={editCause}
        ready={provider.ready}
        makeCard={mode => asking ? notify('助教还在回答，请稍后再制卡。') : run(() => setModal(mode))}
        openBoard={openBoard}
        openAnnotations={(page) => {
          openTab('draft')
          draftRef.current.showAnnotations(page)
        }}
      />
    )}
    {failed && !result && (
      <button className="link" onClick={() => submit(true)}>
        改用参考答案核对
      </button>
    )}
  </>
  const paper = <>
    <header className="progress-head">
      <button
        className="counter"
        onClick={() => setModal('sheet')}
        title={progress ? '查看学习路线与连续独立答对题数' : separate ? '题号导航与出题资料' : item.references ? '答题卡与出题资料' : '答题卡'}
        aria-label={separate ? '题号导航' : '答题卡'}
      >
        {progress ? <Route size={17} /> : <Grid3X3 size={17} />}
        <strong>{position + 1}</strong>
        {progress ? (
          <span className="muted">
            {phaseLabels[item.path.phase]}
            {latest && !result && (
              <span className="path-streak">
                {' · 连对 '}
                {repairing ? progress.repairStreak + '/' + repairGoal : progress.streak + '/' + mainGoal}
              </span>
            )}
          </span>
        ) : (
          <span className="muted">/ {config.count}</span>
        )}
        <ChevronDown size={14} />
      </button>
      <div className="sep" />
      <span className="kind">{q.kind}</span>
      {q.level && (
        <span
          title={q.level}
          className={'level ' + (q.level === '进阶' ? 'advanced' : q.level === '基础' ? 'basic' : '')}
        >
          <i>
            <b />
            <b />
            <b />
          </i>
          <span>{q.level}</span>
        </span>
      )}
      <div className="question-ink-slot" ref={setInkSlot} />
      <div className="ml row">
        {!drawing && !questionReplay && (!submitted || result) &&
          <button className={'quiet correction-toggle' + (item.excluded ? ' review' : item.correction ? ' blue' : '')}
            title="题目纠错" aria-label="题目纠错" onClick={correct}>
            <MessageSquareWarning /><span>{item.correction?.status === 'open' ? '待处理' : '纠错'}</span>
          </button>}
        {!!result?.optionNotes?.length && !questionReplay && (
          <button
            className="quiet option-toggle"
            title="选项订正"
            aria-label="选项订正"
            aria-pressed={showNotes}
            onClick={() => setShowNotes(!showNotes)}
          >
            <PencilLine />
            <span>订正</span>
          </button>
        )}
        {(!readOnly || state.flag) && (
          <button
            className={'quiet flag-toggle ' + (state.flag ? 'blue' : '')}
            title={state.flag ? '已标记' : '标记'}
            aria-label="标记"
            aria-pressed={Boolean(state.flag)}
            onClick={() => update({ flag: !state.flag })}
            disabled={readOnly}
          >
            <Bookmark fill={state.flag ? 'currentColor' : 'none'} />
            <span>标记</span>
          </button>
        )}
        <QuestionReading
          session={session}
          itemId={item.id}
          sheet={sheet}
          questionExpanded={questionExpanded}
          ready={draft.ready}
          onExcerpt={!readOnly && !asking ? async () => {
            try {
              if (bridge) await flushNativeInk()
              draftRef.current.flush()
              setModal('excerpt')
            } catch (error) { notify(error.message) }
          } : undefined}
          onZoom={setZoom}
          onResetZoom={resetZoom}
          visualZoom={visualZoom}
          notify={notify}
        />
        {readOnly ? (
          <button className="quiet" title="时间线" onClick={() => setModal('timeline')}>
            <History />
            <span>时间线</span>
          </button>
        ) : (
          <button
            className="quiet draw-toggle"
            title={drawing ? '完成圈画' : window.learnOSInstantInk ? '展开圈画工具（Apple Pencil 可直接圈画）' : '圈画'}
            aria-label={drawing ? '完成圈画' : '圈画'}
            aria-pressed={drawing}
            onClick={toggleDrawing}
          >
            {drawing ? <Check /> : <PencilLine />}
            <span>{drawing ? '完成' : '圈画'}</span>
          </button>
        )}
        {!separate && mode === 'split' && (
          <button className="iconBtn expand-question" aria-label="题目全屏" title="题目全屏"
            onClick={() => changeLayout('question')}>
            <Maximize2 />
          </button>
        )}
      </div>
      {questionExpanded && sideTabs}
    </header>
    <div className="question-scroll" ref={sheet}>
      <div className="question-zoom-frame">
        <div className="question-zoom-plane" data-zoom="1">
          <Ink
            ref={questionRef}
            layer="question"
            onReplay={setQuestionReplay}
            toolbarSlot={inkSlot}
            active={drawing}
            {...inkProps}
          >
            <div className={'question-body' + (!readOnly ? ' working' : '')}>
              <div className="stem">
                {embedded ? answer : <Content text={!separate && numbered ? parts[0] : q.prompt} />}
              </div>
              <div className={!separate && split ? 'split' : 'stack'}>
                {!!q.blocks?.length && (
                  <div className="illustration">
                    <Content
                      blocks={q.blocks}
                      values={state.values}
                      onChange={readOnly ? undefined : (values) => update({ values })}
                    />
                  </div>
                )}
                {separate ? Answer === Choices && <Choices q={q} value={state.answer} readOnly /> : !embedded && answer}
              </div>
            </div>
          </Ink>
        </div>
      </div>
      {!separate && feedback}
    </div>
  </>
  const footer = (
    <footer className="exercise-footer">
      <button
        className="btn previous"
        aria-label="上一题"
        disabled={!position}
        onClick={() => open(position - 1)}
      >
        <ChevronLeft />
        <span>上一题</span>
      </button>
      {!result && progress && (
        <button className="quiet skip" disabled={asking} onClick={() => setModal('skip')}>
          还不会
        </button>
      )}
      {worksheet && !last && !pendingGrade && (
        <button
          className="quiet skip worksheet-action"
          title={generation.error || (generation.missing ? '已就绪 ' + items.length + ' / ' + config.count + ' 题' : worksheetEnd)}
          onClick={() => setModal('sheet')}
        >
          {generation.error ? <span className="review">已中断</span> : generation.missing ? '出题中' : worksheetEnd}
        </button>
      )}
      {!readOnly && !progress && !worksheet && !last && (
        <button className="quiet skip" aria-label="跳过此题" onClick={next}>
          跳过
        </button>
      )}
      {!readOnly && (
        <label className="uncertain ml" title={worksheet ? '在整卷报告里标记这道题' : '答对也停下来查看解析，并记为待巩固'}>
          <input
            type="checkbox"
            checked={Boolean(state.uncertain)}
            onChange={(e) => update({ uncertain: e.target.checked })}
          />
          不确定
        </label>
      )}
      <button
        className={'btn primary submit' + (readOnly ? ' ml' : '')}
        onClick={onPrimary}
        aria-keyshortcuts={(plainEnter ? 'Enter ' : '') + primaryAriaShortcut}
        title={
          actionLabel +
          '（' +
          primaryShortcut +
          '）' +
          (!readOnly && q.mode === 'blanks' ? '，Enter 换空，最后一空' + actionLabel : '')
        }
      >
        {progressLabel ? <AIActivity>{progressLabel}</AIActivity> : <>
          {operation === 'complete' ? '已完成' : busy ? '请稍候…' : actionLabel}
          <kbd aria-hidden="true">
            {!plainEnter && primaryModifier}
            <CornerDownLeft />
          </kbd>
          <ArrowRight className="next-arrow" />
        </>}
      </button>
    </footer>
  )
  const tutor = (
    <Tutor bottom={chatPanel} separate={separate} notes={notes} insert={insert} pin={source => {
      notes.toggle(source)
      if (notes.pin?.source !== source) openTab('draft')
    }} order={order} showOriginal={showOriginal}
      {...{ item, scene, send, busy, attach, setAttach, openBoard, composer, region }}
      clearRegion={() => chooseRegion(null)}
      active={chatVisible}
      sending={asking}
      inputRef={tutorInput}
    />
  )
  const draftPaper = (
    <Ink
      layer="draft"
      notes={notes}
      drawings={draft.drawings}
      annotations={result?.annotations}
      work={result?.work}
      result={result}
      chat={item.chat}
      timeline={item.timeline}
      onAsk={askFromDraft}
      itemId={item.id}
      onAskRegion={askFromDraft}
      onCard={image => {
        setCardCrop(image)
        setModal('regionCard')
      }}
      ref={draftRef}
      active={draftVisible}
      {...inkProps}
      events={draft.ready ? events : []}
    />
  )
  return (
    <>
      <span className="practice-announcement" role="status" aria-atomic="true">
        {progressLabel || (draft.ready && (summary
          ? ['第 ' + (position + 1) + ' 题', summary.verdict, summary.mastery, ...summary.choices].join('，')
          : previousCorrect && '上一题回答正确，已进入第 ' + (position + 1) + ' 题'))}
      </span>
      <div className="practice-head" inert={busy}>
        <div className={'topic' + (repairing ? ' repair-topic' : '')} title={topicTitle}>
          <span>{repairing ? config.topic : item.subject || '综合'}</span>
          <ChevronRight size={16} />
          <h1>{item.rubric && item.tags.length > 1 ? '综合练习 · ' + item.tags.length + ' 个考点' : topicTitle}</h1>
        </div>
        <div className="study-tools">
          <button
            className={'save ' + status}
            onClick={() => (draft.problem ? setModal('save') : draft.background())}
            title={draft.problem || '自动同步练习进度'}
          >
            {showSuccess ? (
              <CircleCheck aria-label="回答正确" />
            ) : status === 'pending' ? (
              <CloudOff />
            ) : (
              <CloudCheck />
            )}
            <span className={showSuccess ? 'mastered' : ''}>
              {showSuccess ? '答对了' : status === 'pending' ? '待同步' : status === 'saved' ? '已保存' : '保存中'}
            </span>
          </button>
          <div className="sep" />
          <Clock duration={draft.duration} target={config.target} />
          {!readOnly && (
            <button className="pause" aria-label="暂停练习" onClick={() => update({ paused: true })}>
              <Pause size={15} fill="currentColor" />
            </button>
          )}
          {separate && ['draft', 'chat'].map(name => (
            <button key={name} className="quiet settings" aria-pressed={desk[name]}
              aria-label={name === 'draft' ? '草稿纸' : 'AI 助教'}
              title={name === 'draft' ? '草稿纸' : 'AI 助教'}
              onClick={() => setDesk(prev => ({ ...prev, [name]: !prev[name], front: name }))}>
              {name === 'draft' ? <NotebookPen /> : <Sparkles />}
              <span>{name === 'draft' ? '草稿纸' : 'AI 助教'}</span>
            </button>
          ))}
          <button className="quiet settings split-settings"
            aria-label={separate ? '题下作答' : '独立答题卡'} title={separate ? '切回题下作答' : '独立答题卡'}
            onClick={() => changeLayout('split', separate ? 'inline' : 'separate')}>
            <FileText /><span>{separate ? '题下作答' : '独立答题卡'}</span>
          </button>
          <button className="quiet settings split-settings" aria-label="分栏方向" aria-haspopup="dialog"
            title="分栏方向" onClick={() => setModal('panes')}>
            {wide ? <Columns3 /> : stacked ? <Rows2 /> : <Columns2 />}
            <span>分栏方向</span>
          </button>
          <button className="quiet settings" aria-label="新建练习" title="新建练习" onClick={setup}>
            <Plus />
            <span>新建练习</span>
          </button>
          <button
            className="quiet settings"
            title={focus ? '退出专注模式' : '进入专注模式'}
            aria-pressed={focus}
            onClick={() => setFocus(!focus)}
          >
            <Scan />
            <span>{focus ? '退出专注' : '专注'}</span>
          </button>
        </div>
      </div>
      {separate ? (
        <PracticeDesk state={desk} setState={setDesk} setFront={raiseDesk} stacked={stacked}
          disabled={busy || !draft.ready} leftHanded={panes.leftHanded}
          zoom={{ question: paperZoom, answer: cardZoom, chat: chatZoom }}
          content={{
            question: <section className="exercise">{paper}</section>,
            answer: <section className="exercise">
              <div className="question-scroll" ref={card}>
                <div className="question-zoom-frame">
                  <div className="question-zoom-plane" data-zoom="1">
                    {answer}
                    {feedback}
                  </div>
                </div>
              </div>
              {footer}
            </section>,
            draft: draftPaper,
            chat: tutor,
          }} />
      ) : <div className={'workspace' + (questionExpanded ? ' question-expanded' : mobileSide ? ' mobile-side' : '')}
        data-triple={triple || undefined} data-left={panes.leftHanded || undefined}
        data-reverse={panes.leftHanded && !stacked && mode === 'split' || undefined}
        data-stacked={stacked && !questionExpanded || undefined} inert={busy || !draft.ready}>
        <section className="exercise" inert={mobileSide || expanded}>
          {paper}
          {footer}
        </section>
        <Divider key={[stacked,triple,panes.leftHanded].join('/')} triple={triple} stacked={stacked} panes={panes} setPanes={setPanes} />
        <aside className={'side' + (expanded ? ' expanded' : '')}>
          {!questionExpanded && sideTabs}
          <div className={'side-panels' + (questionExpanded ? ' draft-desktop' : '')}>
            <div className={desktop ? 'draft-desktop' : 'side-content'} hidden={!desktop && !chatVisible}>
              {desktop && floating.question && (
                <DraftWindow {...windows} name="question" label="题目">
                  <div className="window-stem">
                    <Content text={q.prompt} blocks={q.blocks} values={state.values ?? {}} />
                    {Answer === Choices && <Choices q={q} value={state.answer} readOnly />}
                  </div>
                </DraftWindow>
              )}
              <DraftWindow {...windows} name="chat" label="AI 助教" hidden={!chatVisible}>
                {tutor}
              </DraftWindow>
            </div>
            {triple && <Divider inner triple panes={panes} setPanes={setPanes} />}
            <DraftWindow {...windows} name="draft" label="草稿纸" floating={questionExpanded && canFloat} hidden={!draftVisible}>
              {draftPaper}
            </DraftWindow>
          </div>
        </aside>
        <div className="mobile-switch" inert={mode !== 'split'}>
          <button className={!mobileSide ? 'current' : ''} onClick={() => setMobileSide(false)}>
            <FileText />
            题目
          </button>
          <button className={mobileSide && tab === 'draft' ? 'current' : ''} onClick={() => openTab('draft')}>
            <NotebookPen />
            草稿纸
          </button>
          <button className={mobileSide && tab === 'chat' ? 'current' : ''} onClick={() => openTab('chat')}>
            <Sparkles />
            AI 助教
          </button>
          {mobileSide && tab === 'draft' && (
            <button className="expand-draft" aria-label="全屏草稿纸" onClick={() => changeLayout('draft')}>
              <Maximize2 />
            </button>
          )}
        </div>
      </div>}
      {modal === 'panes' && (
        <SplitSettings panes={panes} canInline={canInline} hasParts={q.partCount > 1} change={direction => changeLayout('split', direction)}
          close={() => setModal('')} />
      )}
      {modal === 'correction' && <QuestionCorrection {...{ item, configureAI }} spaceId={session.spaceId} ready={provider.ready}
        save={saveCorrection} onClose={() => setModal('')} />}
      {modal === 'cause' && <CauseEditor cause={item.result.cause} value={item.attribution}
        save={saveAttribution} onClose={() => setModal('')} />}
      {reference && <ReferencePicker pair={reference} close={() => insert(null)} add={(source, part) => {
        if (notes.add(source, part, draftRef.current.page)) {
          insert(null)
          openTab('draft')
        }
      }} />}
      {original && <OriginalSheet events={events} selection={original.draftSelection}
        number={original.draftNumber} close={() => showOriginal(null)} />}
      {modal === 'excerpt' && <QuestionExcerpt sheet={sheet} events={events} drawings={draft.drawings}
        active={draftRef.current?.page} close={() => setModal('')}
        onAdd={(changes, edit) => {
          update({}, changes, edit)
          setModal('')
          openTab('draft')
        }} />}
      {modal === 'regionCard' && <CardGenerator spaceId={session.spaceId} crop={cardCrop}
        ready={provider.ready} configureAI={configureAI}
        initial={{ subject: item.subject || config.subject || '', topic: topicTitle, count: 1,
          request: '请先核验手写步骤，再提炼成一张能独立复习的卡片。原稿如有误，请在背面说明原因和正确做法。看不清的内容不要猜测。' }}
        onClose={() => { setModal(''); setCardCrop(null) }}
        onSaved={message => {
          setModal('')
          setCardCrop(null)
          notify(message || '已保存记忆卡')
        }} />}
      {(modal === 'card' || modal === 'aiCards') && result && <MakeCard item={item} spaceId={session.spaceId}
        ready={provider.ready} generate={modal === 'aiCards'}
        correction={item.correction} onClose={() => setModal('')}
        onSaved={message => {
          setModal('')
          notify((message || '已保存记忆卡') + '，可在「学习 → 记忆卡片」中复习。')
        }} />}
      {draft.recovery && (
        <Modal title="发现两份进度">
          <div className="stack">
            <p>另一页面已同步新的作答。本机还有待同步的记录，可以另存为一道练习。</p>
            <button className="btn primary" disabled={busy} onClick={retry}>
              另存并继续本机练习
            </button>
            <DraftDownload draft={draft} notify={notify}>
              下载本机记录
            </DraftDownload>
            <button
              className="btn"
              disabled={busy}
              onClick={() => draft.acceptServer().catch((e) => setRecoveryError(e.message))}
            >
              放弃本机修改并使用服务器进度
            </button>
            {recoveryError && <p className="error">{recoveryError}</p>}
          </div>
        </Modal>
      )}
      {state.paused && !readOnly && !draft.recovery && (
        <Modal title="练习已暂停" onClose={() => update({ paused: false })}>
          <div className="stack">
            <p>
              第 {position + 1} 题 · 用时 {time(draft.duration())}
            </p>
            <button className="btn primary" onClick={() => update({ paused: false })}>
              <Play />
              继续作答
            </button>
            <button className="btn" onClick={report}>
              保存并返回{reportLabel}
            </button>
          </div>
        </Modal>
      )}
      {modal.type === 'unselected' && (
        <Modal title="还没选择答案" onClose={() => setModal('')}>
          <div className="stack">
            <p>这道题还没有选中任何选项，要直接提交吗？</p>
            <div className="row">
              <button className="btn ml" disabled={busy} onClick={() => {
                setModal('')
                submit(modal.local, true)
              }}>仍然提交</button>
              <button className="btn primary" onClick={() => setModal('')}>返回选择</button>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'skip' && (
        <Modal title="这题还不会？" onClose={() => setModal('')}>
          <div className="stack">
            <p>查看解析后会记为待巩固，并计入题量上限。作答和草稿会保留。</p>
            <div className="row">
              <button className="btn ml" disabled={busy} onClick={() => setModal('')}>继续作答</button>
              <button className="btn primary" disabled={busy} onClick={skipAdaptive}>查看解析</button>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'sheet' && progress && (
        <Modal title="学习路线" onClose={() => setModal('')}>
          <p>
            {adaptiveEndLabel(session) || '自动题量'} · 已提交 {items.filter((i) => i.result).length} 题，最多 {config.count} 题
          </p>
          <small className="muted">
            主线连续独立答对 {progress.streak} / {mainGoal} 题
            {progress.next?.phase === 'repair' && ` · 补练 ${progress.repairStreak} / ${repairGoal} 题`}
          </small>
          <LearningPath
            session={session}
            position={position}
            flag={state.flag}
            open={(i) => (i === position ? setModal('') : open(i))}
          />
          <QuestionSources item={item} />
        </Modal>
      )}
      {waiting && (
        <WorksheetWait {...{ session, generation, target }} close={() => setModal('')} />
      )}
      {modal === 'sheet' && worksheet && (
        <Worksheet
          {...{ session, generation, state, events, position, busy, asking, report, reportLabel, unselected }}
          close={() => setModal('')}
          open={i => i === position ? setModal('') : open(i)}
          grading={operation === 'worksheet'}
          error={submitError}
          submit={submitWorksheet}
          followup={() => { setModal(''); followup(session) }}
          original={config.followupOf || config.examRef || config.examSources ? ref => {
            setModal('')
            if (config.followupOf) resume({ id: config.followupOf }, 0)
            else exam(ref || config.examRef)
          } : undefined}
        >
          {!!item.references?.length && <QuestionSources item={item} />}
        </Worksheet>
      )}
      {modal === 'sheet' && !progress && !worksheet && (
        <Modal title="答题卡" onClose={() => setModal('')}>
          <p>
            {sourceName(config)} · 已提交 {items.filter((i) => i.result).length} / {config.count} 题
          </p>
          <QuestionSources item={item} />
          <div className="sheet-grid">
            {Array.from({ length: config.count }, (_, i) => {
              const current = i === position
              const flagged = current ? state.flag : items[i]?.flag
              const mastery = items[i]?.result?.mastery
              const label = masteryLabels[mastery] || (i > items.length ? '未开启' : '未提交')
              return (
                <button
                  className={current ? 'btn selected' : 'btn'}
                  key={i}
                  aria-current={current ? 'step' : undefined}
                  aria-label={'第 ' + (i + 1) + ' 题，' + label + (flagged ? '，已标记' : '')}
                  disabled={i > items.length}
                  onClick={() => (current ? setModal('') : open(i))}
                >
                  <b>
                    {i + 1}
                    {current && <small>当前</small>}
                    {flagged && <Bookmark aria-hidden="true" />}
                  </b>
                  <span className={mastery || 'muted'}>{label}</span>
                </button>
              )
            })}
          </div>
          <small className="muted">
            {config.retry ? '按选题顺序重练，使用参考答案核对或自评。' : '题目会按练习进度逐道开启。'}
          </small>
        </Modal>
      )}
      {modal === 'timeline' && (
        <Modal title="作答时间线" onClose={() => setModal('')}>
          <Timeline item={item} />
        </Modal>
      )}
      {modal === 'save' && (
        <Modal title="同步进度" onClose={() => setModal('')}>
          <div className="stack">
            <p>{draft.problem}</p>
            <button
              className="btn"
              onClick={() => {
                draft.background()
                setModal('')
              }}
            >
              <RefreshCw />
              重试同步
            </button>
            <DraftDownload draft={draft} notify={notify}>
              <Download />
              导出本页进度
            </DraftDownload>
            <button className="btn" onClick={() => location.reload()}>
              重新载入服务器进度
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
