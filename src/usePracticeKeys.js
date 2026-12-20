import { useEffect, useEffectEvent } from 'react'

export const primaryAriaShortcut = 'Control+Enter Meta+Enter'
export const primaryModifier = /Mac|iPad|iPhone/i.test(navigator.platform) ? '⌘' : 'Ctrl'
export const primaryShortcut = primaryModifier + ' + Enter'

export function usePracticeKeys({ sheet, enabled, onPrimary, readOnly }) {
  const primary = useEffectEvent(onPrimary)
  useEffect(() => {
    if (!enabled) return
    // Enter on a keyboard-focused option still selects/toggles that button.
    // After a mouse selection some browsers keep focus on the clicked button.
    let clickedOption = null
    function click(e) {
      clickedOption = e.detail > 0 ? e.target.closest?.('.options > button.option') : null
    }
    function keydown(e) {
      if (e.key !== 'Enter') {
        clickedOption = null
        return
      }
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey || e.shiftKey) return
      const root = sheet.current
      if (!root || root.closest('[inert]') || document.querySelector('dialog[open], .popover, .ink-palette'))
        return
      const target = e.target
      // Navigation focuses main, and drawing on the canvas can leave focus there.
      const background = target === document.body || target === root || target === root.closest('main')
      if (!(target instanceof HTMLElement) || (!background && !root.closest('.workspace')?.contains(target))) return

      // Opt in built-in answer controls only. Embedded widgets, toolbars and
      // the tutor keep their own Enter behavior.
      if (target.isContentEditable || target.closest('.illustration')) return
      const option = target.matches('.options > button.option')
      const blank = target.matches('.blank-answer') && !target.closest('.part-answers')
      const uncertain = target.matches('.uncertain input')
      const text = target.matches('textarea[aria-label="作答"], .part-answers .blank-answer')
      const submitButton = target.matches('.exercise-footer .submit')
      const shortcut = e.ctrlKey || e.metaKey
      if (shortcut) {
        // Writing can leave focus on the last brush or the divider.
        const drawingControl = target.matches('.divider, .draw-toggle, .ink-tools button, .blank-switch')
        if (!(background || option || blank || uncertain || submitButton || text || drawingControl)) return
      } else if (submitButton) {
        if (e.repeat) e.preventDefault()
        return
      } else if (readOnly) {
        if (!(background || blank || text)) return
      } else {
        const choice =
          (background || (option && target === clickedOption)) &&
          root.querySelector('.options > button.option[aria-pressed=true]')
        if (!(blank || uncertain || choice)) return
      }
      e.preventDefault()
      if (e.repeat) return
      if (blank && !shortcut && !readOnly) {
        const blanks = [...root.querySelectorAll('.blank-answer')]
        const next = blanks[blanks.indexOf(target) + 1]
        if (next) {
          next.focus()
          return
        }
      }
      primary()
    }
    window.addEventListener('click', click)
    window.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('click', click)
      window.removeEventListener('keydown', keydown)
    }
  }, [sheet, enabled, readOnly])
}
