import { useSyncExternalStore } from 'react'

const preference = matchMedia('(prefers-color-scheme: dark)')
const subscribers = new Set()
const isDark = () => document.documentElement.dataset.theme === 'dark'

function themeSetting() {
  return localStorage.getItem('theme') || 'system'
}
function apply() {
  const choice = themeSetting()
  const black = choice === 'black'
  const dark = black || choice === 'dark' || (choice === 'system' && preference.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.toggleAttribute('data-black', black)
  document.querySelector('meta[name=theme-color]').content = black ? '#000000' : dark ? '#202226' : '#ffffff'
  window.webkit?.messageHandlers?.learnOSInk?.postMessage({ action: 'theme', dark, black }).catch(() => {})
  subscribers.forEach((render) => render())
}
function subscribe(listener) {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}
export function useThemeSetting() {
  return useSyncExternalStore(subscribe, themeSetting)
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
  if (e.key === 'theme' || e.key === null) apply()
})
apply()
