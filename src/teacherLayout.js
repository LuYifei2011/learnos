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

// Place a measured label outside the requested edge of a rectangle.
function beside(r, [w, h], side, width, distance, shift = 0) {
  const pos = [center(r, 0) - w / 2, center(r, 1) - h / 2]
  const i = axis(side)
  pos[i] = r[edge(side)] + (sign(side) < 0 ? -distance - [w, h][i] : distance)
  pos[1 - i] += shift
  if (i === 1) pos[0] = clamp(pos[0], 8, width - w - 8)
  return [pos[0], pos[1], pos[0] + w, pos[1] + h]
}

export function layoutBoard(entries, sizes, fit, width, ink, left = 0, top = 0) {
  const occupied = []
  let extent = null
  const scale = (r) => r?.map((n, i) => (n - (i % 2 ? top : left)) * fit)
  const items = entries.map((e, i) => ({
    entry: e,
    type: e.type,
    side: e.side,
    a: scale(e.anchor),
    b: scale(e.to),
    size: sizes[i] ?? [0, 0],
    lines: [],
  }))
  const limits = () => [
    0,
    Math.min(ink.top, extent?.[1] ?? ink.top),
    width,
    Math.max(ink.bottom, extent?.[3] ?? ink.bottom),
  ]
  function reserve(item, r) {
    occupied.push(r)
    extent = union(extent, r)
    item.box = union(item.box, r)
    return r
  }
  function clear(r) {
    return r[0] >= 0 && r[2] <= width && !ink.occupied(r) && !occupied.some((b) => overlap(b, r))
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
  for (const item of items) {
    const { side, a, size, type } = item
    if (!a || !size[0] || type === 'connect') continue
    const bounds = footprint(a)
    let best
    for (const s of sides) {
      const far = Math.abs(limits()[edge(s)] - bounds[edge(s)]) + 8
      for (const d of [4, 12, 24, 40, 60, 96, far]) {
        for (const shift of [0, -16, 16, -32, 32, -56, 56]) {
          const score = d + Math.abs(shift) + (s === side ? 0 : 36)
          if (best && score >= best.score) continue
          const r = beside(bounds, size, s, width, d, shift)
          if (clear(expand(r, 2))) best = { score, r, d, s }
        }
      }
    }
    if (!best) continue
    const { r, d, s } = best
    const i = axis(s)
    // Link displaced text with a thin pointer when there's room.
    if (d >= 12) {
      const p = [center(bounds, 0), center(bounds, 1)]
      p[i] = bounds[edge(s)] + sign(s) * 2
      const q = p.map((n, j) => clamp(n, r[j], r[j + 2]))
      if (clear(segment(p, q))) line(item, [p, q], false, true)
    }
    item.text = reserve(item, r)
    // An overhead bridge should land above an oxidation number, not cut
    // through it. Extend the endpoint along this side without moving its x.
    if (d <= 24 && size[0] < 110 && size[1] < 45) {
      const next = [...bounds]
      next[edge(s)] = r[edge(s)]
      outlines.set(String(a), next)
    }
  }

  function ports(a, side, gap) {
    const i = axis(side)
    return [0.5, 0.22, 0.78].map((t) => {
      const p = [a[0] + t * (a[2] - a[0]), a[1] + t * (a[3] - a[1])]
      p[i] = footprint(a)[edge(side)] + sign(side) * gap
      return p
    })
  }
  // If an earlier label or row of writing blocks both straight routes,
  // run a bent lead out to a rail beyond the occupied area.
  function lead(box, side, rail) {
    const open = (p, q) => clear(expand(segment(p, q), 1.5))
    for (const p of ports(box, side, 4)) {
      const end = [p[0], rail]
      if (open(p, end)) return [p, end]
      for (const d of [8, 16, 32]) {
        const q = [p[0], p[1] + d * sign(side)]
        if (!open(p, q) || d >= Math.abs(rail - p[1])) continue
        for (const dx of [12, -12, 24, -24, 48, -48, 96, -96]) {
          const x = clamp(q[0] + dx, 3, width - 3)
          const bend = [x, q[1]],
            end = [x, rail]
          if (open(q, bend) && open(bend, end)) return [p, q, bend, end]
        }
      }
    }
  }
  function bridge(item) {
    const { a, b, side, size } = item
    const order = [side, ...sides.filter((s) => s !== side)].filter(Boolean)
    const extent = limits()
    let fallback
    for (const s of order) {
      const i = axis(s),
        dir = sign(s)
      for (const d of [14, 9, 7, 6, 24, 36, 48, 60, 80, 104, 136, 172, 210, Infinity]) {
        const gap = d === 6 ? 2 : d < 14 ? 2.5 : 5
        const padding = d === 6 ? 1 : 2
        const starts = ports(a, s, gap),
          ends = ports(b, s, gap)
        const base = dir < 0 ? Math.min(starts[0][i], ends[0][i]) : Math.max(starts[0][i], ends[0][i])
        const rail = d === Infinity ? extent[edge(s)] + dir * 24 : base + d * dir
        if (!i && (rail < 4 || rail > width - 4)) continue
        for (const p of starts)
          for (const q of ends) {
            if (Math.abs(p[1 - i] - q[1 - i]) < 8) continue
            const u = [...p],
              v = [...q]
            u[i] = v[i] = rail
            const bar = segment(u, v)
            if (!clear(expand(bar, padding))) continue
            const text = size[0] ? beside(bar, size, s, width, 3) : null
            if (text && !clear(expand(text, 2))) continue
            const route = { points: [p, u, v, q], text }
            const cost =
              Number(!clear(expand(segment(p, u), padding))) + Number(!clear(expand(segment(v, q), padding)))
            if (!cost) return route
            if (!fallback || cost < fallback.cost) fallback = { ...route, cost }
          }
      }
    }
    for (const s of order.filter((s) => axis(s) === 1)) {
      const rail = extent[edge(s)] + sign(s) * 24
      const start = lead(a, s, rail),
        end = lead(b, s, rail)
      if (!start || !end || Math.abs(start.at(-1)[0] - end.at(-1)[0]) < 4) continue
      const bar = segment(start.at(-1), end.at(-1))
      const text = size[0] ? beside(bar, size, s, width, 3) : null
      return { points: [...start, ...end.reverse()], text }
    }
    return fallback
  }
  for (const item of items) {
    if (item.type !== 'connect' || !item.a || !item.b) continue
    const route = bridge(item)
    if (!route) continue
    line(item, route.points, true)
    if (route.text) item.text = reserve(item, route.text)
  }

  // Continue on the same paper, keeping the order of derivation steps.
  for (const item of items) {
    const [w, h] = item.size
    if (w && !item.text) {
      const y = limits()[3] + 9
      item.text = reserve(item, [12, y, 12 + w, y + h])
    }
    item.box ??= [0, 0, 0, 0]
  }
  return { items, top: Math.floor(extent?.[1] ?? 0), bottom: Math.ceil(extent?.[3] ?? 0) }
}
