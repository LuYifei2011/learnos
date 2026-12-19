// The always-on question canvas sits above WebKit. Let input fields, graphs
// and embedded answer canvases own the initial touch, even from the Pencil.
// Choice buttons are deliberately left writable so one can cross out options.
const controls = [
  '.blank-answer', '.graph-interactive', '[data-ink-target]',
  'a[href]', 'input', 'textarea', 'select', 'summary', 'button:not(.option)', '[contenteditable=true]',
].join(',')

export function questionExclusions(content) {
  const origin = content.getBoundingClientRect()
  const rects = []
  for (const node of content.querySelectorAll(controls)) {
    // A handwritten blank already includes its own toolbar and canvas.
    if (node.parentElement.closest('.blank-answer, [data-ink-target]')) continue
    for (const { left, top, width, height } of node.getClientRects()) {
      if (width && height) rects.push([left - origin.left, top - origin.top, width, height])
    }
  }
  return rects
}

// UIKit sometimes hit-tests before it knows a touch is a finger. Only in
// that case a native tap recognizer sends us the point on the paper.
export function tapQuestion(content, x, y) {
  if (!content.closest('.ink-instant') || content.closest('[inert], [hidden]')) return
  const { left, top } = content.getBoundingClientRect()
  const choice = document.elementFromPoint(left + x, top + y)?.closest('.options > button.option')
  if (choice && content.contains(choice) && !choice.disabled) choice.click()
}
