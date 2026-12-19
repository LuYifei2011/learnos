export const cardKinds = { basic: '问答', formula: '公式补全', image: '图片挖空' }
export const ratings = { again: '忘了', hard: '模糊', good: '记住了' }
export const retryMinutes = 10
export const marker = '{{空}}'
export const maxCardBatch = 10

// Remove inline image data before applying a card's character limits.
export function cardText(value) {
  return value.replace(/!\[[^\]]*\]\([^)]+\)|data:image\/[\w.+-]+;base64,[\w+/=]*/gi, '〔图片未带入〕')
}

// Keep case, exponents and subscripts significant. A different answer to an
// existing prompt must never silently replace the learner's original card.
export function cardKey({ subject, front, kind, imageId, masks }) {
  const clean = text => text.trim().normalize('NFC').replace(/\s+/g, ' ')
  const key = [clean(subject), clean(front)]
  if (kind === 'image') key.push(imageId, masks.map(({ x, y, w, h }) => [x, y, w, h]))
  return JSON.stringify(key)
}
