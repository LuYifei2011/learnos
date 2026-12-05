// Emit only complete objects from an {"items":[...]} response. For other
// envelopes (e.g. a Markdown fence) let the final JSON parser handle it.
export function worksheetStream(emit) {
  let stage = 'header', header = '', item = ''
  let depth = 0, quoted = false, escaped = false
  return delta => {
    for (const c of delta) {
      if (stage === 'stop') return
      if (stage === 'header') {
        header += c
        if (c === '[') stage = /^\s*\{\s*"items"\s*:\s*\[$/.test(header) ? 'start' : 'stop'
        else if (header.length > 128) stage = 'stop'
        continue
      }
      if (stage === 'separator' || stage === 'start') {
        if (/\s/.test(c)) continue
        if (stage === 'separator') {
          stage = c === ',' ? 'start' : 'stop'
          continue
        }
        if (c !== '{') { stage = 'stop'; return }
        stage = 'item'
      }
      item += c
      if (escaped) escaped = false
      else if (quoted && c === '\\') escaped = true
      else if (c === '"') quoted = !quoted
      else if (!quoted && c === '{') depth++
      else if (!quoted && c === '}' && --depth === 0) {
        let value
        try { value = JSON.parse(item) } catch { stage = 'stop'; return }
        emit(value)
        item = ''
        stage = 'separator'
      }
    }
  }
}
