import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import './suggestInput.css'

export const stages = ['小学', '初中', '高中', '大学']

const normalize = text => text.trim().normalize('NFKC').toLowerCase()

export function SuggestInput({ items, value, onValueChange, onCommit, ...props }) {
  const id = useId()
  const input = useRef(null)
  const menu = useRef(null)
  // Reopening shows alternatives even when the saved value is an exact match.
  const [query, setQuery] = useState(null)
  const [active, setActive] = useState(-1)
  const [limit, setLimit] = useState(60)
  const matches = []
  if (query !== null) {
    const term = normalize(query)
    const partial = []
    for (const item of new Set(items)) {
      if (!item || (props.maxLength && item.length > props.maxLength)) continue
      const key = normalize(item)
      if (key.startsWith(term)) matches.push(item)
      else if (key.includes(term)) partial.push(item)
    }
    for (const item of partial) matches.push(item)
  }
  const open = matches.length > 0
  function search(text) {
    setQuery(text)
    setActive(-1)
    setLimit(60)
    if (menu.current) menu.current.scrollTop = 0
  }
  function choose(item) {
    search(null)
    if (onCommit) onCommit(item)
    else if (item !== value) onValueChange(item)
  }

  useLayoutEffect(() => {
    if (!open) return
    const el = input.current
    const list = menu.current
    const viewport = window.visualViewport
    function position(event) {
      if (event?.target === list) return
      const rect = el.getBoundingClientRect()
      const top = viewport?.offsetTop ?? 0
      const left = viewport?.offsetLeft ?? 0
      const right = left + (viewport?.width ?? window.innerWidth)
      const above = rect.top - top - 12
      const below = top + (viewport?.height ?? window.innerHeight) - rect.bottom - 12
      const up = below < 240 && above > below
      const width = Math.min(Math.max(180, rect.width), right - left - 16)
      Object.assign(list.style, {
        width: width + 'px',
        left: Math.max(left + 8, Math.min(rect.left, right - width - 8)) + 'px',
        top: (up ? rect.top - 4 : rect.bottom + 4) + 'px',
        transform: up ? 'translateY(-100%)' : '',
        maxHeight: Math.min(280, up ? above : below) + 'px',
      })
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) search(null)
    })
    observer.observe(el)
    position()
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [open])

  useLayoutEffect(() => {
    menu.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function keyDown(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape' && open) {
      search(null)
    } else if (e.key === 'Enter' && matches[active]) {
      choose(matches[active])
    } else if (e.key === 'Enter' && onCommit && value.trim()) {
      choose(value.trim())
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open && !items.some(Boolean)) return
      if (!open) search('')
      const next = e.key === 'ArrowDown' ? active + 1 : Math.max(0, active - 1)
      if (!open || next < matches.length) {
        setActive(next)
        if (next >= limit) setLimit(limit + 60)
      }
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <span className="suggest-input">
      <input {...props} ref={input} value={value} role="combobox" autoComplete="off"
        aria-autocomplete="list" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={matches[active] ? id + '-' + active : undefined}
        onFocus={() => search('')} onClick={() => { if (!open) search('') }}
        onBlur={() => search(null)} onKeyDown={keyDown}
        onChange={e => {
          search(e.target.value)
          onValueChange(e.target.value)
        }} />
      {items.some(Boolean) && (
        <span className="suggest-toggle" aria-hidden="true" onMouseDown={e => e.preventDefault()}
          onClick={e => {
            e.preventDefault()
            if (input.current.matches(':disabled')) return
            input.current.focus()
            search(open ? null : '')
          }}>
          <ChevronDown size={15} />
        </span>
      )}
      {open && createPortal(
        <div ref={menu} className="suggest-menu" id={id} role="listbox"
          aria-label={props['aria-label'] || input.current.labels?.[0]?.textContent}
          onMouseDown={e => e.preventDefault()}
          onScroll={e => {
            const list = e.currentTarget
            if (limit < matches.length && list.scrollHeight - list.scrollTop - list.clientHeight < 100)
              setLimit(limit + 60)
          }}>
          {matches.slice(0, limit).map((item, i) => (
            <div role="option" key={item} id={id + '-' + i} aria-selected={item === value}
              className={i === active ? 'active' : ''} onClick={() => choose(item)}>
              {item}{item === value && <Check size={16} />}
            </div>
          ))}
        </div>,
        input.current.closest('dialog') || document.body
      )}
    </span>
  )
}
