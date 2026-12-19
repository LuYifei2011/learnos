import {
  BookOpen, CalendarDays, ChartNoAxesCombined, GraduationCap, History, Layers, MessagesSquare,
  NotebookTabs, PenLine, BookOpenCheck,
} from 'lucide-react'
import './navigation.css'

export const pages = [
  ['dashboard', CalendarDays, '今天'],
  ['practice', GraduationCap, '学习'],
  ['library', BookOpen, '知识库'],
  ['history', BookOpenCheck, '复盘'],
  ['assistant', MessagesSquare, 'AI 助手'],
]

const sections = {
  practice: [
    ['practice', PenLine, '智能练习'],
    ['lessons', GraduationCap, 'AI 新课'],
    ['cards', Layers, '记忆卡片'],
  ],
  history: [
    ['history', History, '学习记录'],
    ['mistakes', NotebookTabs, '错题本'],
    ['trends', ChartNoAxesCombined, '趋势与周报'],
  ],
}

const labels = items => Object.fromEntries(items.map(([key, , title]) => [key, title]))
const primaryLabels = labels(pages)
export const titles = { ...primaryLabels, ...labels(Object.values(sections).flat()), causes: '错因分析' }

const tabFor = page => page === 'causes' ? 'mistakes' : page
export function sectionFor(page) {
  return Object.keys(sections).find(key => sections[key].some(([id]) => id === tabFor(page))) || page
}

export function SectionNav({ page, navigate, busy }) {
  const section = sectionFor(page)
  if (!sections[section]) return null
  return (
    <nav className="section-nav" aria-label={primaryLabels[section]} inert={busy}>
      {sections[section].map(([id, Icon, title]) => (
        <button key={id} onClick={() => navigate(id)} aria-current={tabFor(page) === id ? 'page' : undefined}>
          <Icon size={17} />{title}
        </button>
      ))}
    </nav>
  )
}
