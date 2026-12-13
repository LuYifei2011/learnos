import { useSyncExternalStore } from 'react'

const preference = matchMedia('(prefers-color-scheme: dark)')
const subscribers = new Set()
const isDark = () => document.documentElement.dataset.theme === 'dark'

export function themeSetting() {
  return localStorage.getItem('theme') || 'system'
}
function apply() {
  const choice = themeSetting()
  const dark = choice === 'dark' || (choice === 'system' && preference.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = dark ? '#202226' : '#ffffff'
  window.webkit?.messageHandlers?.learnOSInk?.postMessage({ action: 'theme', dark }).catch(() => {})
  subscribers.forEach((render) => render())
}
function subscribe(listener) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}
export function useDark() {
  return useSyncExternalStore(subscribe, isDark)
}
export function setTheme(choice) {
  localStorage.setItem('theme', choice)
  apply()
}

preference.addEventListener('change', apply)
window.addEventListener('storage', (e) => {
  if (e.key === 'theme') apply()
})
apply()
