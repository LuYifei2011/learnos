import { normalizeMath } from '../shared/mathMarkdown.js'

// Mark fields before Markdown can interpret a run of underscores as emphasis
// or a horizontal rule. Never split a TeX group or a URL to insert a control.
export const blankMarker = '〔LearnOS填空〕'
export function blankPrompt(text, slots) {
  if (!text || !slots.length || text.includes(blankMarker)) return null
  let count = 0, unsafe = false
  const holes = /[_＿]{3,}|\\square\b|□/g
  const field = () => '`' + blankMarker + slots[count++] + '`'
  const result = normalizeMath(text).replace(
    /```[\s\S]*?```|`[^`\n]*`|\]\([^\n)]*\)|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|[_＿]{3,}|\\square\b|□/g,
    match => {
      if (match.startsWith('`') || match.startsWith(']')) return match
      if (!match.startsWith('$')) return field()
      const parts = match.replace(/^\$\$?|\$\$?$/g, '').split(holes)
      if (parts.length === 1) return match
      return parts.map((part, i) => {
        if ((part.match(/{/g)?.length ?? 0) !== (part.match(/}/g)?.length ?? 0)) unsafe = true
        return (i ? field() : '') + (part.trim() ? '$' + part.trim() + '$' : '')
      }).join('')
    })
  return !unsafe && count === slots.length ? result : null
}
