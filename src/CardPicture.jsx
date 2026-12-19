import { useRef, useState } from 'react'
import { Eye, EyeOff, Undo2 } from 'lucide-react'
import './cardEditor.css'

// Coordinates always refer to the displayed image, including after rotation or resizing.
function point(event) {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
  const clamp = n => Math.min(1, Math.max(0, n))
  return { x: clamp((event.clientX - left) / width), y: clamp((event.clientY - top) / height) }
}

function rectangle(start, end) {
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y),
  }
}

function bounds({ x, y, w, h }) {
  return { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }
}

export function CardPicture({ imageId, masks, revealed, previewUrl, onChange }) {
  const drag = useRef()
  const [selection, setSelection] = useState(null)
  const [original, setOriginal] = useState(false)
  const [ratio, setRatio] = useState()
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const show = revealed || original
  const drawing = onChange && ratio && !original && masks.length < 12

  function start(e) {
    if (!drawing || !e.isPrimary || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, start: point(e) }
  }
  function finish(e) {
    if (drag.current?.id !== e.pointerId) return
    const box = rectangle(drag.current.start, point(e))
    drag.current = null
    setSelection(null)
    if (!drawing || e.type !== 'pointerup') return
    if (box.w < .01 || box.h < .01) return setError('请拖动框选，每条边至少占图片对应边长的 1%。')
    setError('')
    onChange([...masks, box])
  }

  if (failed) return <small role="alert" className="error">图片载入失败，请检查网络或重新选择图片。</small>
  return (
    <>
      {onChange && <div className="row wrap card-mask-tools">
        <small className="muted" role="status">{original ? '原图' : '拖动框选'} · {masks.length} / 12</small>
        <button type="button" className="link ml" disabled={!masks.length}
          onClick={() => { setError(''); setOriginal(!original) }}>
          {original ? <><EyeOff />继续框选</> : <><Eye />看原图</>}
        </button>
        <button type="button" className="link" disabled={!masks.length}
          onClick={() => { setOriginal(false); setError(''); onChange(masks.slice(0, -1)) }}>
          <Undo2 />撤销
        </button>
      </div>}
      {error && <small role="alert" className="error">{error}</small>}
      <div className={'card-picture' + (drawing ? ' drawing' : '')} style={{ '--picture-ratio': ratio }}
        onPointerDown={start} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onPointerMove={e => {
          if (e.pointerId === drag.current?.id) setSelection(rectangle(drag.current.start, point(e)))
        }}>
        <img src={previewUrl || '/api/attachments/' + imageId} draggable={false}
          alt={show ? '原图，边框标出挖空位置' : '图片中有 ' + masks.length + ' 处遮挡'}
          onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)}
          onError={() => setFailed(true)} />
        {masks.map((box, i) => <span key={i} aria-hidden="true" style={bounds(box)}
          className={show ? 'revealed' : ''}>{!show && i + 1}</span>)}
        {selection && <span className="selecting" style={bounds(selection)} />}
      </div>
    </>
  )
}
