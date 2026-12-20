import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Keyboard, PenLine, Maximize2, Check } from 'lucide-react'
import { answerLabel } from '../shared/answerSlots'
import { Ink } from './Ink'
import { BlankPrompt, Rich } from './Rich'
import { PartNotes, partNotes, stepScore } from './PartReview'
import { flushNativeInk } from './useNativeInk'

export function Blanks({
  q, partPrompts, pairParts, rubric, result, value, onChange, readOnly, handwritten,
  onMode, boards, events, onEvent, native, local, inlinePrompts, changePlacement,
  writingMode, setWritingMode, hidden, setHidden,
}) {
  const parts = !!q.partCount
  const [expanded, setExpanded] = useState(null)
  const [fallback, setFallback] = useState(false)
  const inline = !!inlinePrompts && !fallback
  const ordinary = result?.blankGrades?.map(({ id }) => ({ id, slot: id, blank: id, marks: 1 }))
  const slots = q.answerSlots
  const fields = useRef(null)
  const switched = useRef(null)
  const mode = useRef(writingMode)
  useLayoutEffect(() => { mode.current = writingMode }, [writingMode])
  useLayoutEffect(() => {
    // A Markdown link, code fence or malformed table can consume a marker.
    // Fall back as a unit so the field order never changes.
    if (inline && fields.current.querySelectorAll('[data-slot]').length !== value.length) setFallback(true)
  }, [inline, value.length])
  useLayoutEffect(() => {
    if (!inline || readOnly) setExpanded(null)
  }, [inline, readOnly])
  useLayoutEffect(() => {
    if (expanded) fields.current.querySelector('[data-expanded]')?.scrollIntoView({ block: 'nearest' })
  }, [expanded])
  function write(change, edit) {
    onEvent(change, edit)
    if (!inline) return
    // Ink and PencilKit both publish completed strokes. Do not change the
    // writing geometry while a pencil is down or on an idle timer.
    const stroke = (Array.isArray(change) ? change : [change]).findLast(e => e.type === 'stroke')
    if (!stroke || stroke.tool === 'eraser') return
    const page = stroke.page
    const nearEdge = mode.current === 'smart' && !slots?.[page - 1]?.short &&
      stroke.points.some(([x, y]) => x > stroke.width * .72 || y > stroke.height * .82)
    setExpanded(prev => prev === page || nearEdge ? page : null)
  }
  useLayoutEffect(() => {
    const i = switched.current
    if (i == null) return
    switched.current = null
    const field = fields.current.querySelector('[data-slot="' + (i + 1) + '"]')
    field.querySelector('.blank-answer').focus({ preventScroll: true })
    field.scrollIntoView({ block: 'nearest' })
  }, [handwritten])

  function renderField(i, embedded = false) {
    const text = value[i]
    const blank = i + 1
    const address = slots?.[i]
    const title = answerLabel(q, blank)
    const multiline = parts && !address?.blank
    const Field = multiline ? 'textarea' : 'input'
    const writing = handwritten.includes(blank)
    const large = embedded && expanded === blank && writing
    const preview = embedded && writing && writingMode === 'large' && !large && !readOnly
    const rows = ordinary ? partNotes(ordinary, result.blankGrades, blank)
      : parts && result?.steps && partNotes(rubric, result.steps, blank)
    const show = rows && !hidden[blank]
    const method = writing ? '键盘' : '手写'
    async function toggle() {
      if (writing && native) {
        try { await flushNativeInk() } catch (error) { return native.notify(error.message) }
      }
      boards.current[i]?.flush()
      setExpanded(!writing && embedded && writingMode === 'large' ? blank : null)
      switched.current = i
      onMode(
        writing ? handwritten.filter((n) => n !== blank) : [...handwritten, blank].sort((a, b) => a - b)
      )
    }
    return (
      <div key={i} className={embedded ? 'line-field' : slots ? 'answer-field' : 'blank-field'} data-slot={blank}
        data-expanded={large || undefined} data-writing={writing || undefined}
        data-short={address?.short || undefined} data-part={parts && !slots ? blank : undefined}>
        {!slots && partPrompts && <Rich text={partPrompts[i]} />}
        <div className="blank-head">
          <span>{embedded && address ? '第 ' + address.blank + ' 空' : title}{parts && !slots && ' · 正式作答'}{show && <span data-snapshot-ignore=""> · {stepScore(rows)}</span>}</span>
          {embedded && writing && (writingMode !== 'direct' || readOnly) && (
            <button type="button" className="blank-switch" data-snapshot-ignore=""
              aria-label={title + (large ? '完成' : '放大')} aria-expanded={large}
              onClick={() => setExpanded(large ? null : blank)}>
              {large ? <Check size={15} /> : <Maximize2 size={15} />}
              {large ? '完成' : '放大'}
            </button>
          )}
          {rows && (
            <button type="button" className="blank-switch" data-snapshot-ignore=""
              aria-label={title + '批注'} aria-pressed={show} title={show ? '隐藏批注' : '显示批注'}
              onClick={() => setHidden(prev => ({ ...prev, [blank]: !prev[blank] }))}>
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
              {!embedded && (show ? '隐藏批注' : '显示批注')}
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              data-snapshot-ignore
              className="blank-switch"
              aria-label={title + '改用' + method}
              title={'切换为' + method + '，仅提交当前显示的答案'}
              onClick={toggle}
            >
              {writing ? <Keyboard size={15} /> : <PenLine size={15} />}
              {method}
            </button>
          )}
        </div>
        {writing ? (
          <div
            className="blank-answer"
            data-ink-target
            role="group"
            tabIndex={readOnly ? -1 : 0}
            aria-label={title + '手写答案'}
            onPointerDownCapture={(e) => {
              if (e.target.matches('canvas')) e.currentTarget.focus({ preventScroll: true })
            }}
          >
            <Ink
              ref={(node) => {
                boards.current[i] = node
              }}
              layer="blank"
              native={preview ? null : native}
              blank={blank}
              part={title}
              partMarks={show ? rows : undefined}
              events={events}
              onEvent={write}
              active
              readOnly={readOnly || preview}
            />
            {preview && <button type="button" className="line-preview" data-snapshot-ignore=""
              aria-label={title + '放大书写'} onClick={() => setExpanded(blank)}>
              <span>点按放大书写</span>
            </button>}
          </div>
        ) : (
          <Field
            className="blank-answer"
            rows={multiline ? 6 : undefined}
            aria-label={title}
            value={text}
            onFocus={() => setExpanded(null)}
            readOnly={readOnly}
            placeholder={readOnly ? '未填写' : '输入答案'}
            onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
          />
        )}
        {multiline && !writing && text && (
          <details><summary>查看排版</summary><Rich text={text} /></details>
        )}
        {show && <PartNotes rows={rows} />}
      </div>
    )
  }

  const renderInline = slot => renderField(slot - 1, true)
  return (
    <div className={parts ? 'blanks part-answers' + (pairParts && !inline ? ' paired' : '') : 'blanks'}>
      {(changePlacement || ordinary) && <div className="line-options" data-snapshot-ignore="">
        {changePlacement && <button type="button" className="link" onClick={changePlacement}>{inlinePrompts ? '题下作答' : '题干内作答'}</button>}
        {inline && !readOnly && <label>横线手写
          <select aria-label="横线手写" value={writingMode} onChange={e => {
            setExpanded(null)
            setWritingMode(e.target.value)
          }}>
            <option value="smart">智能放大</option>
            <option value="direct">始终原位</option>
            <option value="large">始终放大</option>
            <option value="manual">手动放大</option>
          </select>
        </label>}
        {ordinary && <span>练习计分 · 每空 1 分 · {stepScore(result.blankGrades.map(s => ({ ...s, marks: 1 })))}</span>}
      </div>}
      {parts && !readOnly && <small className="muted">{slots ? '每空可单独切换手写或键盘。' : '每问单独作答。'}草稿纸整题共用。仅提交当前显示的答案。</small>}
      <div className={'blank-fields' + (inline ? ' in-stem' : '')} ref={fields}>
        {inlinePrompts && !inline && !slots && <Rich text={q.prompt} />}
        {slots ? Array.from({ length: q.partCount }, (_, i) => {
          const part = i + 1
          const rows = result?.steps && rubric.filter(s => s.part === part).map(s => ({ ...s, ...result.steps[s.id - 1] }))
          const prompt = inline && inlinePrompts[i]
          const rest = slots.filter(field => field.part === part && (!prompt || field.short))
          return <div key={part} className="blank-field" data-part={part}>
            {prompt ? <BlankPrompt text={prompt} render={renderInline} /> : partPrompts && <Rich text={partPrompts[i]} />}
            {rows && <strong data-snapshot-ignore="" className="part-score">第 {part} 问 · {stepScore(rows)}</strong>}
            {rest.length > 0 && <div className="experiment-fields">
              {rest.map(({ slot }) => renderField(slot - 1))}
            </div>}
          </div>
        }) : inline ? <BlankPrompt text={inlinePrompts[0]} render={renderInline} /> : value.map((_, i) => renderField(i))}
      </div>
      {!readOnly && handwritten.length > 0 && local && (
        <small className="muted blank-local">未启用 AI 批改，手写答案提交后可对照参考答案自评。</small>
      )}
    </div>
  )
}
