import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Keyboard, PenLine } from 'lucide-react'
import { Ink } from './Ink'
import { Rich } from './Rich'
import { PartNotes, partNotes, stepScore } from './PartReview'
import { flushNativeInk } from './useNativeInk'

export function Blanks({ q, partPrompts, pairParts, rubric, result, value, onChange, readOnly, handwritten, onMode, boards, events, onEvent, native, local }) {
  const parts = !!q.partCount
  const [hidden, setHidden] = useState({})
  const Field = parts ? 'textarea' : 'input'
  const fields = useRef(null)
  const switched = useRef(null)
  useLayoutEffect(() => {
    const i = switched.current
    if (i == null) return
    switched.current = null
    const field = fields.current.children[i]
    field.querySelector('.blank-answer').focus({ preventScroll: true })
    field.scrollIntoView({ block: 'nearest' })
  }, [handwritten])

  return (
    <div className={parts ? 'blanks part-answers' + (pairParts ? ' paired' : '') : 'blanks'}>
      {parts && !readOnly && <small className="muted">每问单独作答，草稿纸整题共用。仅提交各问当前显示的答案。</small>}
      <div className="blank-fields" ref={fields}>
        {value.map((text, i) => {
          const blank = i + 1
          const title = '第 ' + blank + (parts ? ' 问' : ' 空')
          const writing = handwritten.includes(blank)
          const rows = parts && result?.steps && partNotes(rubric, result.steps, blank)
          const show = rows && !hidden[blank]
          const method = writing ? '键盘' : '手写'
          async function toggle() {
            if (writing && native) {
              try { await flushNativeInk() } catch (error) { return native.notify(error.message) }
            }
            boards.current[i]?.flush()
            switched.current = i
            onMode(
              writing ? handwritten.filter((n) => n !== blank) : [...handwritten, blank].sort((a, b) => a - b)
            )
          }
          return (
            <div key={i} className="blank-field" data-part={parts ? blank : undefined}>
              {partPrompts && <Rich text={partPrompts[i]} />}
              <div className="blank-head">
                <span>{title}{parts && ' · 正式作答'}{show && <span data-snapshot-ignore=""> · {stepScore(rows)}</span>}</span>
                {rows && (
                  <button type="button" className="blank-switch" data-snapshot-ignore=""
                    aria-label={title + '批注'} aria-pressed={show}
                    onClick={() => setHidden(prev => ({ ...prev, [blank]: !prev[blank] }))}>
                    {show ? <EyeOff size={15} /> : <Eye size={15} />}
                    {show ? '隐藏批注' : '显示批注'}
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
                    native={native}
                    blank={blank}
                    part={parts}
                    partMarks={show ? rows : undefined}
                    events={events}
                    onEvent={onEvent}
                    active
                    readOnly={readOnly}
                  />
                </div>
              ) : (
                <Field
                  className="blank-answer"
                  rows={parts ? 6 : undefined}
                  aria-label={title}
                  value={text}
                  readOnly={readOnly}
                  placeholder={readOnly ? '未填写' : '输入答案'}
                  onChange={(e) => onChange(value.map((v, j) => (j === i ? e.target.value : v)))}
                />
              )}
              {parts && !writing && text && (
                <details><summary>查看排版</summary><Rich text={text} /></details>
              )}
              {show && <PartNotes rows={rows} />}
            </div>
          )
        })}
      </div>
      {!readOnly && handwritten.length > 0 && local && (
        <small className="muted blank-local">未启用 AI 批改，手写答案提交后可对照参考答案自评。</small>
      )}
    </div>
  )
}
