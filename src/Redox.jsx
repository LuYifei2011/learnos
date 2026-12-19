import { useLayoutEffect, useRef, useState } from 'react'
import { valence } from './teacherLayout.js'

// Use the actual typeset widths of the symbols. Coefficients, subscripts
// and multi-letter elements must never shift the arrow onto a neighbor.
export function Redox({ reaction }) {
  const { equation, electrons, changes, condition } = reaction
  const formula = useRef()
  const [rails, setRails] = useState([])
  useLayoutEffect(() => {
    const row = formula.current
    function measure() {
      const mid = (index) => {
        const node = row.querySelector('[data-atom="' + index + '"]')
        return node.offsetLeft + node.offsetWidth / 2
      }
      setRails(changes.map(({ indices }) => indices.map(mid)))
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const child of row.children) observer.observe(child)
    return () => observer.disconnect()
  }, [changes])

  return (
    <div
      className="redox"
      ref={formula}
      role="img"
      aria-label={
        equation +
        ' ' +
        condition +
        '，' +
        changes
          .map(
            ({ element, values }, i) => element + values.join('变为') + (i ? '失' : '得') + electrons + '个电子'
          )
          .join('，')
      }
    >
      {[...equation.matchAll(/[A-Z][a-z]?|\^\d*[+-]|\d+|./g)].map(({ 0: token, index }) => {
        const change = changes.find((c) => c.indices.includes(index))
        const sub = /^\d/.test(token) && /[a-zA-Z)\]]/.test(equation[index - 1] ?? '')
        return (
          <span key={index} data-atom={index}>
            {change && <small>{valence(change.values[change.indices.indexOf(index)])}</small>}
            {sub ? (
              <sub>{token}</sub>
            ) : token.startsWith('^') ? (
              <sup>{token.slice(1)}</sup>
            ) : token === '=' ? (
              <span className="redox-equals">
                <small>{condition}</small>=
              </span>
            ) : token === '+' ? (
              ' + '
            ) : (
              token
            )}
          </span>
        )
      })}
      {rails.map(([left, right], i) => (
        <div key={i} className={'redox-rail ' + (i ? 'loss' : 'gain')} style={{ left, width: right - left }}>
          <span>
            {i ? '失' : '得'} {electrons}e<sup>−</sup>
          </span>
        </div>
      ))}
    </div>
  )
}
