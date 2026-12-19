import './aiActivity.css'

export function AIActivity({ children }) {
  return (
    <span className="ai-activity">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M10 3Q11.5 11.5 20 13Q11.5 14.5 10 23Q8.5 14.5 0 13Q8.5 11.5 10 3Z" />
        <path d="M19 0Q19.8 4.2 24 5Q19.8 5.8 19 10Q18.2 5.8 14 5Q18.2 4.2 19 0Z" />
        <circle cx="20" cy="20" r="1.6" />
      </svg>
      <span>{children}</span>
    </span>
  )
}
