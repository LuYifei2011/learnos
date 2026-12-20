import { ArrowLeftRight, Columns2, Minus, PictureInPicture2, Plus } from 'lucide-react'
import { DraftWindow } from './DraftWindow'
import { Divider } from './PracticeSplit'
import { deskNames } from './practiceScene'
import './practiceDesk.css'

const labels = { question: '试卷', answer: '答题卡', draft: '草稿纸', chat: 'AI 助教' }

function Zoom({ label, zoom: { visualZoom, setZoom, resetZoom } }) {
  if (!setZoom) return null
  return <div className="desk-zoom" role="group" aria-label={label + '缩放'}>
    <button aria-label={'缩小' + label} disabled={visualZoom <= 1} onClick={() => setZoom(visualZoom - .25)}><Minus /></button>
    <button aria-label={'还原' + label + '比例'} onClick={resetZoom}>{Math.round(visualZoom * 100)}%</button>
    <button aria-label={'放大' + label} disabled={visualZoom >= 4} onClick={() => setZoom(visualZoom + .25)}><Plus /></button>
  </div>
}

// Keep four stable sibling windows. Docking, raising and swapping them only
// changes their geometry, preserving focus, scroll, zoom and live ink.
export function PracticeDesk({ state, setState, setFront, stacked, leftHanded, content, zoom, disabled }) {
  const visible = name => name === 'question' || name === 'answer' || state[name]
  const dock = state.order.filter(n => visible(n) && !state.detached.includes(n))
  const count = dock.length
  const columns = count >= 3 || count === 2 && !stacked
  const rows = count >= 3 || count === 2 && stacked
  function area(i) {
    if (count <= 1) return '1 / 1'
    if (count === 2) return i ? (stacked ? '3 / 1' : '1 / 3') : '1 / 1'
    if (count === 3) return (stacked
      ? ['1 / 1 / 2 / 4', '3 / 1', '3 / 3']
      : ['1 / 1 / 4 / 2', '1 / 3', '3 / 3'])[i]
    return (stacked ? ['1 / 1', '3 / 1', '1 / 3', '3 / 3'] : ['1 / 1', '1 / 3', '3 / 1', '3 / 3'])[i]
  }
  function swap(name, other) {
    setState(prev => ({ ...prev, order: prev.order.map(n => n === name ? other : n === other ? name : n) }))
  }
  function toggle(name, floating) {
    setState(prev => ({
      ...prev, front: floating ? undefined : name,
      detached: floating ? prev.detached.filter(n => n !== name) : [...prev.detached, name],
    }))
  }
  return <div className="workspace practice-desk" data-left={leftHanded || undefined}
    data-columns={columns || undefined} data-rows={rows || undefined}
    data-three={count === 3 ? stacked ? 'rows' : 'columns' : undefined} inert={disabled}>
    {deskNames.map(name => {
      const label = labels[name]
      const floating = state.detached.includes(name)
      const index = dock.indexOf(name)
      const next = dock[index + 1] ?? dock[0]
      const action = floating ? '将' + label + '放入分栏' : '将' + label + '转为浮窗'
      const exchange = '交换' + label + '与' + labels[next] + '的位置'
      const controls = <>
        {zoom[name] && <Zoom label={label} zoom={zoom[name]} />}
        {!floating && count > 1 && <button type="button" title={exchange} aria-label={exchange}
          onClick={() => swap(name, next)}><ArrowLeftRight /></button>}
        <button type="button" title={action} aria-label={action} onClick={() => toggle(name, floating)}>
          {floating ? <Columns2 /> : <PictureInPicture2 />}
        </button>
        {(name === 'chat' || name === 'draft') && <button aria-label={'收起' + label}
          onClick={() => setState(prev => ({ ...prev, [name]: false }))}><Minus /></button>}
      </>
      return <DraftWindow key={name} {...{ name, label, floating, state, setState, setFront }}
        front={state.front} hidden={!visible(name)} desk={{ style: { gridArea: area(index) }, controls }}>
        {content[name]}
      </DraftWindow>
    })}
    {columns && <Divider panes={state} setPanes={setState} desk />}
    {rows && <Divider panes={state} setPanes={setState} desk stacked />}
  </div>
}
