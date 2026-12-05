import { Rich } from './Rich'

export function Annotations({ marks, fit, note, choose }) {
  return (
    <div className="ink-annotations">
      <svg width="100%" height="100%" aria-hidden="true">
        {marks.map((m, i) => {
          if (m.type === 'unplaced') return null
          const x1 = m.x1 * fit,
            x2 = m.x2 * fit,
            y1 = m.y1 * fit,
            y2 = m.y2 * fit
          return (
            <g key={i} opacity={note != null && note !== i ? 0.45 : 1} onClick={() => choose(i)}>
              {m.type === 'circle' && (
                <ellipse
                  cx={(x1 + x2) / 2}
                  cy={(y1 + y2) / 2}
                  rx={Math.abs(x1 - x2) / 2}
                  ry={Math.abs(y1 - y2) / 2}
                />
              )}
              {(m.type === 'line' || m.type === 'arrow') && <line x1={x1} y1={y1} x2={x2} y2={y2} />}
              {m.type === 'arrow' && (
                <path
                  d="M -8 -4 L 0 0 L -8 4"
                  transform={`translate(${x2} ${y2}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})`}
                />
              )}
            </g>
          )
        })}
      </svg>
      {marks.map((m, i) => {
        // Keep the numbered chip just outside the marked work.
        if (m.type === 'unplaced') return null
        const circle = m.type === 'circle'
        const x = (circle ? Math.max(m.x1, m.x2) : m.x1) * fit
        const y = (circle ? (m.y1 + m.y2) / 2 : m.y1) * fit
        const offset = circle || m.x1 > m.x2 ? 13 : -13
        return (
          <button
            type="button"
            className="ink-note-pin"
            key={i}
            style={{ left: `clamp(16px, ${x + offset}px, 100% - 16px)`, top: `clamp(16px, ${y}px, 100% - 16px)` }}
            aria-label={'AI 批注 ' + (i + 1)}
            aria-pressed={note === i}
            data-pin={i}
            onClick={() => choose(i)}
          >
            <span>{i + 1}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Working({ marks, note, choose, work }) {
  return (
    <section className="draft-review">
      {marks.length > 0 && (
        <ol className="draft-corrections" aria-label="草稿订正">
          {marks.map((m, i) => (
            <li key={i} data-comment={i}>
              <button
                type="button"
                aria-pressed={note === i}
                disabled={m.type === 'unplaced'}
                onClick={() => choose(i)}
              >
                <span>{i + 1}</span>
                {m.text}
              </button>
            </li>
          ))}
        </ol>
      )}
      {!!work?.length && (
        <section className="draft-example" aria-label="解题步骤">
          <h3>解题步骤</h3>
          <Rich blocks={work} />
        </section>
      )}
    </section>
  )
}
