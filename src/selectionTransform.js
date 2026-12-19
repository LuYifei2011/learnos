import { strokeBounds } from './draftViewport.js'

// The preview, web strokes, and PencilKit all use this same rotation and
// scale about the selection centre, followed by a translation on paper.
export function selectionMatrix(strokes, indices, edit) {
  let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity
  for (const i of indices) {
    const box = strokeBounds(strokes[i])
    l = Math.min(l, box.left)
    r = Math.max(r, box.right)
    t = Math.min(t, box.top)
    b = Math.max(b, box.bottom)
  }
  const x = (l+r)/2, y = (t+b)/2
  const radians = edit.angle * Math.PI / 180
  const a = Math.cos(radians) * edit.scale, s = Math.sin(radians) * edit.scale
  return [a, s, -s, a, x + edit.dx - a*x + s*y, y + edit.dy - s*x - a*y]
}

export function localMatrix([a,b,c,d,x,y], left, top) {
  return [a,b,c,d,x + a*left + c*top - left, y + b*left + d*top - top]
}

export function projectStroke(source, [a,b,c,d,tx,ty]) {
  const { native, paperX = 0, paperY = 0, clip, ...stroke } = source
  const scale = Math.hypot(a,b)
  const project = (x,y) => [a*(x+paperX) + c*(y+paperY) + tx, b*(x+paperX) + d*(y+paperY) + ty]
  function rectangle([l,t,r,bottom]) {
    const corners = [[l,t],[r,t],[r,bottom],[l,bottom]].map(([x,y]) => project(x,y))
    const xs = corners.map(p => p[0]), ys = corners.map(p => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  const [left,top,right,bottom] = rectangle([0,0,source.width,source.height])
  const local = (x,y) => {
    const [u,v] = project(x,y)
    return [u-left,v-top]
  }
  const points = stroke.points.map(([x,y,...rest]) => [...local(x,y),...rest])
  const result = { ...stroke, size: stroke.size * scale, paperX: left, paperY: top,
    width: right-left, height: bottom-top, points }
  if (clip) {
    const [l,t,r,h] = rectangle(clip.bounds)
    result.clip = { rule: clip.rule, bounds: [l-left,t-top,r-left,h-top],
      path: clip.path.map(([op,...values]) => {
        const command = [op]
        for (let i = 0; i < values.length; i += 2) command.push(...local(values[i],values[i+1]))
        return command
      }) }
  }
  return result
}

export function transformedLines(strokes, indices, matrix) {
  return indices.map(index => {
    const source = strokes[index]
    const line = projectStroke(source, matrix)
    const box = strokeBounds(source)
    const erasers = (source.cuts ?? []).map(c => ({
      ...c, paperX: source.paperX + c.paperX, paperY: source.paperY + c.paperY,
    }))
    for (let i = index + 1; i < strokes.length; i++) {
      const s = strokes[i]
      if (s.tool !== 'eraser') continue
      const b = strokeBounds(s)
      if (b.left < box.right && b.right > box.left && b.top < box.bottom && b.bottom > box.top) erasers.push(s)
    }
    if (erasers.length) line.cuts = erasers.map(e => {
      const cut = projectStroke(e, matrix)
      return { ...cut, paperX: cut.paperX - line.paperX, paperY: cut.paperY - line.paperY }
    })
    return line
  })
}
