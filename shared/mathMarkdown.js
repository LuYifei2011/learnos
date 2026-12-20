export function normalizeMath(text) {
  return text.replace(
    /```[\s\S]*?```|`[^`\n]*`|\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g,
    (match, inline, display) => {
      if (inline !== undefined) return '$' + inline.trim() + '$'
      if (display !== undefined) return '\n\n$$\n' + display + '\n$$\n\n'
      return match
    }
  )
}
