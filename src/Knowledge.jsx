import { parseTable, parseClassification } from '../shared/knowledgeMarkdown'
import './knowledge.css'

function Table({ table, content }) {
  const { caption, columns, rows } = table
  return (
    <div className="knowledge-scroll" role="region" aria-label={caption || '表格'} tabIndex={0}>
      <table style={{ minWidth: columns * 7 + 'em' }}>
        {caption && <caption>{caption}</caption>}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map(({ text, header, rowSpan, colSpan }, j) => {
                const Cell = header ? 'th' : 'td'
                return (
                  <Cell key={j} scope={header} rowSpan={rowSpan} colSpan={colSpan}>
                    {content(text)}
                  </Cell>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Branches({ nodes, content }) {
  return (
    <ul role="list">
      {nodes.map(({ text, children }, index) => (
        <li key={index}>
          <div className="branch-label">{content(text)}</div>
          {children.length > 0 && (
            <div className="branch-group">
              <span className="branch-brace" aria-hidden="true">
                <svg viewBox="0 0 10 20">
                  <path d="M9 0 Q9 9 1 10 Q9 11 9 20" />
                </svg>
              </span>
              <Branches nodes={children} content={content} />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

// Only interpret named fences. Cell and node Markdown uses the regular
// renderer, so nested fences can't recursively create more diagrams.
export function KnowledgeFence({ node, children, content }) {
  const code = node.children[0]
  const language = code?.properties?.className?.[0]
  if (language !== 'language-table' && language !== 'language-classification')
    return <pre>{children}</pre>
  const source = code.children[0]?.value ?? ''
  try {
    if (language === 'language-table') return <Table table={parseTable(source)} content={content} />
    return (
      <div className="classification" role="group" aria-label="分类图">
        <Branches nodes={parseClassification(source)} content={content} />
      </div>
    )
  } catch (error) {
    return (
      <details className="knowledge-error">
        <summary>{error.message} · 查看源码</summary>
        <pre>{children}</pre>
      </details>
    )
  }
}
