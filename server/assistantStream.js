// Only the leading reply string is a preview. Tool calls, nested strings and
// other envelopes go through the normal, complete response parser.
export const replyOrder =
  '直接回答时 JSON 的第一个字段必须是 reply，先写完整正文，再写引用等其他字段。' +
  '仅在本轮允许且需要补查资料、查询记录或调整学习进度时，先写对应的 searchQueries、studyQuery 或 progressChange，再写 reply。'

export function filterReplyUrls(text, urls) {
  return text.replace(/\/api\/(assets|attachments)\/[\da-f-]{36}/gi, url => urls.includes(url) ? url : '')
}

export function replyStream(urls, emit) {
  let header = '', started = false, finished = false
  let encoded = '', tail = '', length = 0
  return delta => {
    if (finished) return
    if (!started) {
      header += delta
      const match = /^\s*\{\s*"reply"\s*:\s*"/.exec(header)
      if (!match) {
        if (header.length > 128) finished = true
        return
      }
      started = true
      delta = header.slice(match[0].length)
      header = ''
    }

    // Decode only complete JSON escapes. A backslash, a Unicode escape or
    // the two halves of a surrogate pair can land in separate model events.
    const source = encoded + delta
    let end = 0
    while (end < source.length) {
      if (source[end] === '"') {
        finished = true
        break
      }
      const size = source[end] !== '\\' ? 1 : source[end + 1] === 'u' ? 6 : 2
      if (end + size > source.length) break
      end += size
    }
    encoded = finished ? '' : source.slice(end)
    let text
    try {
      text = tail + JSON.parse('"' + source.slice(0, end) + '"')
    } catch {
      finished = true
      return
    }
    // Keep a possible local file path private until its full ID is known.
    tail = finished ? '' : text.match(/(?:[\ud800-\udbff]|\/(?:a|ap|api(?:\/[a-z]{0,11}(?:\/[\da-f-]{0,35})?)?)?)$/i)?.[0] || ''
    text = text.slice(0, text.length - tail.length)
    length += text.length
    if (length > 64000) {
      finished = true
      return
    }
    const safe = filterReplyUrls(text, urls)
    if (safe) emit(safe)
  }
}
