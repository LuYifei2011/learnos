const sides = ['above', 'below', 'left', 'right']
const axis = (side) => (side === 'left' || side === 'right' ? 0 : 1)
const sign = (side) => (side === 'left' || side === 'above' ? -1 : 1)
const edge = (side) => axis(side) + (sign(side) < 0 ? 0 : 2)
const center = (r, i) => (r[i] + r[i + 2]) / 2
const overlap = (a, b) => a[2] > b[0] && b[2] > a[0] && a[3] > b[1] && b[3] > a[1]
const union = (a, b) =>
  !a ? b : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const expand = ([x, y, r, b], n) => [x - n, y - n, r + n, b + n]
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const segment = (a, b) => union([...a, ...a], [...b, ...b])

export const valence = (n) => (n > 0 ? '+' + n : String(n).replace('-', '−'))

// Keep the reaction as one saved teaching step. Only the layout engine
// needs two individually measured labels and four handwriting anchors.
export function expandBridges(entries) {
  return entries.flatMap((entry) => {
    if (entry.type !== 'redox') return entry
    const { changes, electrons, links } = entry.reaction
    return changes.map(({ values }, i) => ({
      ...entry,
      ...links?.[i],
      type: 'connect',
      side: i ? 'below' : 'above',
      text: values.map(valence).join(' → ') + '，' + (i ? '失' : '得') + ' $' + electrons + 'e^-$',
    }))
  })
}

// Place a measured label outside the requested edge of a rectangle.
function beside(r, [w, h], side, width, distance, shift = 0, column) {
  const pos = [center(r, 0) - w / 2, center(r, 1) - h / 2]
  const i = axis(side)
  pos[i] = r[edge(side)] + (sign(side) < 0 ? -distance - [w, h][i] : distance)
  pos[1 - i] += shift
  if (i === 1) pos[0] = clamp(pos[0], (column?.left ?? 0) + 8, (column?.right ?? width) - w - 8)
  return [pos[0], pos[1], pos[0] + w, pos[1] + h]
}

// A cut must be clear across the whole sheet. Protect the full span of a
// stroke, diagram, or link, including whitespace between its two anchors.
function rowsFor(items, ink, clearance = 12) {
  const ranges = [...(ink.ranges ?? [[ink.top, ink.bottom]])]
  for (const item of items) {
    if (!item.a) continue
    const box = item.span
    ranges.push([box[1], box[3], item])
  }
  const rows = []
  for (const [top, bottom, item] of ranges.sort((a, b) => a[0] - b[0])) {
    let row = rows.at(-1)
    if (!row || top - row.bottom >= clearance) {
      row = { top, bottom, items: [] }
      rows.push(row)
    } else row.bottom = Math.max(row.bottom, bottom)
    if (item) row.items.push(item)
  }
  return rows
}

function translate(item, dy) {
  if (!dy) return
  for (const box of [item.box, item.circle, item.text]) {
    if (!box) continue
    box[1] += dy
    box[3] += dy
  }
  for (const line of item.lines) for (const point of line.points) point[1] += dy
}

export function layoutBoard(entries, sizes, fit, width, ink, left = 0, top = 0) {
  const scale = (r) => r?.map((n, i) => (n - (i % 2 ? top : left)) * fit)
  const items = entries.map((entry, i) => ({
    entry,
    index: i,
    type: entry.type,
    side: entry.side ?? 'above',
    a: scale(entry.anchor),
    b: scale(entry.to),
    size: sizes[i] ?? [0, 0],
    lines: [],
  }))
  // A reaction is indivisible. Both bridges must bind to the same row.
  for (const item of items) {
    if (item.type === 'path' && item.a && item.entry.redraw) {
      // A fitted page can make even a correctly anchored arrow unreadable.
      const [x, y, r, b] = item.a
      const [u, v] = item.entry.points[0]
      const visible = item.entry.points.some(([p, q]) => Math.hypot((p - u) * (r - x), (q - v) * (b - y)) >= 8)
      if (!visible || x < 0 || r > width) item.a = undefined
    }
    if (item.a) item.span = item.b ? union(item.a, item.b) : item.a
    if (item.a && item.entry.reaction && ink.boxes) {
      // Keep nearby superscripts attached when the local gutter is thin.
      for (const box of ink.boxes) {
        if (box[3] - box[1] > 20) continue
        if ([item.a, item.b].some((a) => box[0] < a[2] && box[2] > a[0] && box[3] < a[1] && box[3] >= a[1] - 8))
          item.span[1] = Math.min(item.span[1], box[1])
      }
    }
    if (item.entry.reaction && item.side === 'below') {
      const upper = items[item.index - 1]
      if (!upper.span || !item.span || !sameEquation(upper, item)) {
        upper.a = item.a = undefined
      } else upper.span = item.span = union(upper.span, item.span)
    }
  }
  const localWidths = []
  const { gaps, top: start, bottom, placed, extra } = packRows(rowsFor(items, ink), ink, width, localWidths)
  for (const item of placed) items[item.index] = item
  let end = bottom
  for (const item of items) {
    // The alternate may include the original symbols or a longer formula.
    // Its dimensions must not influence whether the inline version fits.
    const missingLine = (item.type === 'connect' || item.type === 'path') && !item.lines.length
    if (!item.text && (missingLine || (item.type !== 'connect' && item.size[0]))) {
      if (item.entry.reaction && item.side === 'below') {
        item.detached = true
        item.box = [0, 0, 0, 0]
        continue
      }
      const [, , w, h] = item.size
      const [tw, th] = w && h ? [w, h] : sizes[item.index] ?? item.size
      item.detached = missingLine || (!!item.a && tw > 0)
      if (item.detached && item.type === 'path') {
        // The auxiliary line and its caption belong to the same drawing.
        item.lines = []
        item.box = undefined
      }
      if (tw && th) {
        end += 9
        item.text = [12, end, 12 + tw, end + th]
        item.box = union(item.box, item.text)
        end += th
      }
    }
    item.box ??= item.text ?? [0, 0, 0, 0]
  }
  return { items, gaps, extra, localWidths, top: Math.floor(start), bottom: Math.ceil(end) }
}

function sameEquation(upper, lower) {
  const boxes = [upper.a, upper.b, lower.a, lower.b]
  const ys = boxes.map((box) => center(box, 1))
  const height = Math.max(...boxes.map((box) => box[3] - box[1]))
  return (
    Math.max(...ys) - Math.min(...ys) <= Math.max(14, height) &&
    Math.max(upper.a[0], lower.a[0]) < Math.min(upper.b[2], lower.b[2])
  )
}

function better(candidate, current) {
  return (
    candidate.unrouted < current.unrouted ||
    (candidate.unrouted === current.unrouted && candidate.missing < current.missing)
  )
}

function packRows(rows, ink, width, localWidths, column) {
  const gaps = [],
    placed = []
  let shift = 0,
    top = ink.top,
    end = -Infinity,
    missing = 0,
    unrouted = 0,
    extra = 0
  for (const [i, row] of rows.entries()) {
    const above = end - shift + 3
    const below = (rows[i + 1]?.top ?? Infinity) - 3
    let layout = placeRow(row, ink, width, above, below, column)
    if (layout.missing && rows.length > 1) {
      const expanded = placeRow(row, ink, width, -Infinity, Infinity, column)
      if (better(expanded, layout)) layout = expanded
    }
    if (!column && ink.boxes && layout.missing) {
      const local = splitColumns(row, ink, width, localWidths)
      if (local && better(local, layout)) layout = local
    }
    const add = Math.ceil(above - layout.top)
    if (i && add > 0) {
      gaps.push({ at: (rows[i - 1].bottom + row.top) / 2, height: add, ...column })
      shift += add
    }
    // Column offsets end at the bottom of this row. Don't count their
    // whitespace again when moving the following full-width row.
    extra = Math.max(extra, shift + (layout.extra ?? 0))
    if (layout.gaps) gaps.push(...layout.gaps)
    for (const item of layout.items) {
      translate(item, shift)
      placed.push(item)
    }
    top = Math.min(top, layout.top + shift)
    end = layout.bottom + shift
    missing += layout.missing
    unrouted += layout.unrouted
  }
  return { placed, gaps, extra, top, bottom: Math.max(end, ink.bottom + shift), missing, unrouted }
}

// An unrelated calculation to the right may fill the entire horizontal
// gutter. Look for vertical seams through this row only. No seam may cut
// through a stroke, a diagram or the span of a pair of linked elements.
function splitColumns(row, ink, width, localWidths) {
  const boxes = ink.boxes.filter((b) => b[1] <= row.bottom && b[3] >= row.top)
  const spans = boxes.concat(row.items.map((item) => item.span)).sort((a, b) => a[0] - b[0])
  const edges = [0]
  let right = spans[0][2]
  for (const box of spans) {
    if (box[0] - right >= 14) edges.push((box[0] + right) / 2)
    right = Math.max(right, box[2])
  }
  edges.push(width)
  const result = { items: [], gaps: [], top: row.top, bottom: row.bottom, missing: 0, unrouted: 0, extra: 0 }
  for (let i = 1; i < edges.length; i++) {
    const left = edges[i - 1],
      right = edges[i]
    const inside = (box) => center(box, 0) >= left && center(box, 0) < right
    // Measure wrapping and responsive images at the actual column width.
    // Never shrink a diagram to a thumbnail or clip a long math expression.
    const available = Math.floor(right - left - 16)
    const items = row.items.filter((item) => inside(item.span)).map((item) => {
      if (item.size[0] <= available || available < (item.entry.block ? 220 : 100)) return item
      localWidths[item.index] = available
      const [, , w, h, cw, ch] = item.size
      if (!cw || !ch || cw > available) return item
      return { ...item, size: [cw, ch, w, h], compact: true }
    })
    if (!items.length) continue
    const ranges = boxes.filter(inside).map((b) => [b[1], b[3]])
    const local = { ...ink, ranges, top: row.top, bottom: row.bottom }
    const rows = rowsFor(items, local, 4)
    const packed = packRows(rows, local, width, localWidths, { left, right, until: row.bottom + 1 })
    result.extra = Math.max(result.extra, packed.extra)
    result.top = Math.min(result.top, packed.top)
    result.bottom = Math.max(result.bottom, packed.bottom)
    result.missing += packed.missing
    result.unrouted += packed.unrouted
    result.items.push(...packed.placed)
    result.gaps.push(...packed.gaps)
  }
  if (result.items.length === row.items.length) return result
}

// Slice only the final composited image, so erasing, replay and snapshots
// stay in paper coordinates. Local offsets stop at their row's lower edge.
export function paintGaps(ctx, source, ratio, gaps) {
  const { width, height } = source
  const px = (n) => Math.round(n * ratio)
  const edges = new Set([0, width])
  for (const gap of gaps)
    if (gap.until != null) {
      edges.add(px(gap.left))
      edges.add(px(gap.right))
    }
  let x = 0
  for (const end of [...edges].sort((a, b) => a - b)) {
    if (end <= x) continue
    const offsets = []
    for (const gap of gaps) {
      if (gap.until != null) {
        if (x < px(gap.left) || x >= px(gap.right)) continue
        offsets.push([px(gap.until), -gap.height])
      }
      offsets.push([px(gap.at), gap.height])
    }
    let y = 0,
      shift = 0
    offsets.push([height, 0])
    for (const [bottom, delta] of offsets.sort((a, b) => a[0] - b[0])) {
      if (bottom > y) ctx.drawImage(source, x, y, end - x, bottom - y, x, y + px(shift), end - x, bottom - y)
      shift += delta
      y = bottom
    }
    x = end
  }
}

function placeRow(row, ink, width, above, below, column) {
  const occupied = []
  let extent = [0, row.top, width, row.bottom]
  const items = row.items.map((item) => ({ ...item, lines: [] })).sort((a, b) => a.index - b.index)
  function reserve(item, r) {
    occupied.push(r)
    extent = union(extent, r)
    item.box = union(item.box, [...r])
    return r
  }
  function clear(r) {
    if (r[0] < (column?.left ?? 0) || r[2] > (column?.right ?? width) || r[1] < above || r[3] > below) return false
    if (occupied.some((b) => overlap(b, r))) return false
    const t = Math.max(r[1], row.top),
      b = Math.min(r[3], row.bottom)
    return t >= b || !ink.occupied([r[0], t, r[2], b])
  }
  function line(item, points, arrow = false, thin = false) {
    item.lines.push({ points, arrow, thin, dashed: item.entry.dashed && !thin })
    for (let i = 1; i < points.length; i++) reserve(item, expand(segment(points[i - 1], points[i]), 1))
  }

  // Mark the handwriting first. Subsequent labels and connectors keep clear
  // of these marks, regardless of the order in a teacher's response.
  const outlines = new Map()
  for (const item of items) {
    const { type, a } = item
    if (!a) continue
    if (type === 'circle') {
      const dx = 2 + (a[2] - a[0]) * 0.1,
        dy = 2 + (a[3] - a[1]) * 0.12
      item.circle = reserve(item, [Math.max(1, a[0] - dx), a[1] - dy, Math.min(width - 1, a[2] + dx), a[3] + dy])
    } else if (type === 'path') {
      const points = item.entry.points.map(([x, y]) => [a[0] + x * (a[2] - a[0]), a[1] + y * (a[3] - a[1])])
      line(item, points, item.entry.arrow)
    } else if (type === 'strike' || type === 'underline') {
      const y = type === 'strike' ? center(a, 1) : a[3] + 3
      line(item, [
        [a[0], y],
        [a[2], y],
      ])
    }
    if (item.box) outlines.set(String(a), union(outlines.get(String(a)) ?? a, item.box))
  }
  const footprint = (a) => outlines.get(String(a)) ?? a

  // Prefer a short, direct label. On a crowded page, try local whitespace
  // on neighboring sides before extending the page above or below the ink.
  function label(item) {
    const { side, a, size, type } = item
    if (!a || !size[0] || type === 'connect') return
    const bounds = footprint(a)
    let best
    for (const s of sides) {
      for (const d of [4, 12, 24, 40]) {
        for (const shift of [0, -16, 16, -32, 32, -56, 56]) {
          const score = d + Math.abs(shift) + (s === side ? 0 : 36)
          if (best && score >= best.score) continue
          const r = beside(bounds, size, s, width, d, shift, column)
          if (!clear(expand(r, 2))) continue
          const p = [center(bounds, 0), center(bounds, 1)]
          p[axis(s)] = bounds[edge(s)] + sign(s) * 2
          const q = p.map((n, j) => clamp(n, r[j], r[j + 2]))
          const pointer = Math.hypot(p[0] - q[0], p[1] - q[1]) >= 10
          if (pointer && !clear(expand(segment(p, q), 0.75))) continue
          best = { score, r, d, s, pointer, p, q }
        }
      }
    }
    if (!best) return
    const { r, d, s, pointer, p, q } = best
    if (pointer) line(item, [p, q], false, true)
    item.text = reserve(item, r)
    // An overhead bridge should land above an oxidation number, not cut
    // through it. Extend the endpoint along this side without moving its x.
    if (d <= 24 && size[0] < 110 && size[1] < 45) {
      const next = [...bounds]
      next[edge(s)] = r[edge(s)]
      outlines.set(String(a), next)
    }
  }

  // A handwritten oxidation number belongs to the atom immediately below.
  // When necessary, start above that superscript instead of crossing it.
  function aboveSymbol(a) {
    let y = footprint(a)[1]
    const maxHeight = Math.min(28, Math.max(12, a[3] - a[1]))
    for (const box of [...(ink.boxes ?? []), ...outlines.values()]) {
      if (
        box[1] < row.top - 7 ||
        box[1] >= y ||
        box[1] < a[1] - maxHeight ||
        box[3] < a[1] - 10 ||
        box[3] > center(a, 1)
      )
        continue
      if (box[0] < a[2] && box[2] > a[0]) y = box[1]
    }
    return y
  }
  function ports(a, side, gap, lift) {
    const i = axis(side)
    return [0.5, 0.22, 0.78].map((t) => {
      const p = [a[0] + t * (a[2] - a[0]), a[1] + t * (a[3] - a[1])]
      p[i] = (lift ?? footprint(a)[edge(side)]) + sign(side) * gap
      return p
    })
  }
  function bridge(item) {
    const { a, b, side, size } = item
    const opposite = { above: 'below', below: 'above', left: 'right', right: 'left' }
    // Keep paired bridges on their respective sides of the equation.
    const paired = items.some((other) => other.type === 'connect' && other.side === opposite[side])
    const order = paired ? [side] : [side, opposite[side]]
    // When the endpoints are stacked, a vertical rail alongside the work
    // can be the only direct route.
    if (!paired && Math.abs(center(a, 1) - center(b, 1)) > Math.abs(center(a, 0) - center(b, 0)))
      order.push(...sides.filter((s) => !order.includes(s)))
    for (const s of order) {
      const i = axis(s),
        dir = sign(s)
      const y1 = s === 'above' && item.entry.reaction ? aboveSymbol(a) : undefined
      const y2 = s === 'above' && item.entry.reaction ? aboveSymbol(b) : undefined
      for (const d of [14, 9, 7, 6, 24, 36, 48, 60]) {
        const gap = d === 6 ? 2 : d < 14 ? 2.5 : 5
        const padding = d === 6 ? 1 : 2
        const starts = ports(a, s, gap, y1),
          ends = ports(b, s, gap, y2)
        const base = dir < 0 ? Math.min(starts[0][i], ends[0][i]) : Math.max(starts[0][i], ends[0][i])
        const rail = base + d * dir
        if (!i && (rail < 4 || rail > width - 4)) continue
        for (const p of starts)
          for (const q of ends) {
            if (Math.abs(p[1 - i] - q[1 - i]) < 8) continue
            const u = [...p],
              v = [...q]
            u[i] = v[i] = rail
            const bar = segment(u, v)
            if (!clear(expand(bar, padding))) continue
            const text = size[0] ? beside(bar, size, s, width, 3, 0, column) : null
            if (text && !clear(expand(text, 2))) continue
            if (!clear(expand(segment(p, u), padding)) || !clear(expand(segment(v, q), padding))) continue
            return { points: [p, u, v, q], text }
          }
      }
    }
  }
  // Only small oxidation numbers attached to an endpoint may precede a
  // bridge. Ordinary captions and corrections must fit around the routes.
  const links = items
    .filter((item) => item.type === 'connect')
    .sort((a, b) => Number(!!b.entry.reaction) - Number(!!a.entry.reaction))
  const numbers = new Set(
    items.filter(
      (item) =>
        item.type === 'label' &&
        item.size[0] < 40 &&
        links.some((link) => String(link.a) === String(item.a) || String(link.b) === String(item.a))
    )
  )
  for (const item of numbers) label(item)
  function route(item) {
    const path = bridge(item)
    if (!path) return false
    line(item, path.points, true)
    if (path.text) item.text = reserve(item, path.text)
    return true
  }
  for (const item of links) {
    if (!item.entry.reaction) {
      route(item)
      continue
    }
    if (item.side !== 'above') continue
    const partner = links.find((other) => other.entry.reaction === item.entry.reaction && other.side === 'below')
    const before = occupied.length,
      bounds = extent
    if (partner && route(item) && route(partner)) continue
    occupied.length = before
    extent = bounds
    item.lines = []
    item.text = item.box = undefined
  }
  for (const item of items) if (!numbers.has(item)) label(item)
  const unrouted = links.filter((item) => !item.lines.length).length
  const missing = unrouted + items.filter((item) => item.type !== 'connect' && item.size[0] && !item.text).length
  return { items, missing, unrouted, top: extent[1], bottom: extent[3] }
}
