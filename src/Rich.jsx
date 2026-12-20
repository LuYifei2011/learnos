import { normalizeMath } from '../shared/mathMarkdown'
import { createContext, useContext, memo, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkMath from 'remark-math'
import remarkGfm from 'remark-gfm'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { blankMarker } from './blankPrompt'
import { Graph } from './Graph'
import { KnowledgeFence } from './Knowledge'
import { Modal } from './ui'
import './rich.css'

const renderers = new Map()

export function registerBlock(type, Component) {
  renderers.set(type, Component)
}

function imageUrl(url, knowledge = false) {
  if (typeof url !== 'string') return undefined
  if (knowledge && /^\/api\/attachments\//i.test(url)) return undefined
  if (
    /^\/api\/(?:assets|attachments)\/[a-f0-9-]{36}$/i.test(url) ||
    /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(url)
  )
    return url
}

function Picture({ src, alt, enlarge }) {
  const [failed, setFailed] = useState(null)
  const [open, setOpen] = useState(false)
  const caption = typeof alt === 'string' ? alt : ''
  if (!src || failed === src) return <small>{caption || '图片'} · 无法载入</small>
  const image = <img src={src} alt={caption} onError={() => setFailed(src)} />
  if (!enlarge) return image
  return (
    <>
      <button type="button" className="knowledge-image" title="查看原图"
        aria-label={`查看原图 ${caption}`} onClick={() => setOpen(true)}>
        {image}
      </button>
      {open && createPortal(
        <Modal wide title="查看原图" onClose={() => setOpen(false)}>
          <div className="knowledge-original" tabIndex={0}>{image}</div>
          {caption && <p>{caption}</p>}
        </Modal>, document.body
      )}
    </>
  )
}

const markdownComponents = {
  img: Picture,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
}
const FieldContext = createContext(null)
function BlankCode({ children, className }) {
  const render = useContext(FieldContext)
  if (typeof children === 'string' && children.startsWith(blankMarker))
    return render(Number(children.slice(blankMarker.length)))
  return <code className={className}>{children}</code>
}
const promptComponents = {
  ...markdownComponents,
  code: BlankCode,
  // A hand-writing pad is a block formatted as an inline box.
  p: ({ children }) => <div className="prompt-line">{children}</div>,
}
export function BlankPrompt({ text, render }) {
  return <FieldContext.Provider value={render}>
    <div className="rich prompt-text"><Body text={text} components={promptComponents} /></div>
  </FieldContext.Provider>
}

const cellComponents = {
  ...markdownComponents,
  img: ({ src, alt }) => <Picture src={src} alt={alt} enlarge />,
}
const cellContent = text => <Body text={text} components={cellComponents} />
const knowledgeComponents = {
  ...cellComponents,
  pre: props => <KnowledgeFence {...props} content={cellContent} />,
}
const remarkPlugins = [remarkGfm, remarkMath]
const rehypePlugins = [[rehypeKatex, { trust: false, maxSize: 20, maxExpand: 1000, strict: 'ignore' }]]

const Body = memo(function Body({ text, components = markdownComponents }) {
  if (typeof text !== 'string' || !text.trim()) return null
  const normalized = normalizeMath(text)
  return (
    <Markdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={components}
      urlTransform={(url, key) => (key === 'src' ? imageUrl(url, components !== markdownComponents) : defaultUrlTransform(url))}
    >
      {normalized}
    </Markdown>
  )
})

const tags = new Set('svg g path ellipse circle rect line polygon polyline text tspan title desc'.split(' '))
const attrs = new Set(
  (
    'viewBox preserveAspectRatio x y x1 y1 x2 y2 dx dy cx cy width height r rx ry d points ' +
    'fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset ' +
    'opacity fill-opacity stroke-opacity transform font-size font-weight font-style text-anchor dominant-baseline'
  ).split(' ')
)

// Accept standalone diagrams from untrusted sources. Render only inert shapes
// and labels inside an image; discard markup that can reference other resources.
function vectorUrl(source) {
  if (typeof source !== 'string' || source.length > 250000 || /<!DOCTYPE|<!ENTITY/i.test(source)) return
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (root.tagName !== 'svg' || doc.querySelector('parsererror')) return
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (!tags.has(node.tagName) || (node.namespaceURI && node.namespaceURI !== 'http://www.w3.org/2000/svg')) {
      node.remove()
      continue
    }
    for (const { name, value } of [...node.attributes]) {
      if (!attrs.has(name) || /url\s*\(|[\\:]/i.test(value)) node.removeAttribute(name)
    }
  }
  if (!root.parentNode) return
  if (!root.namespaceURI) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root))
}

function Vector({ block }) {
  const src = useMemo(() => vectorUrl(block.svg), [block.svg])
  return <Picture src={src} alt={block.alt} />
}

function Other({ block }) {
  if (typeof block === 'string' || typeof block?.text === 'string') return <Body text={block?.text ?? block} />
  return (
    <details>
      <summary>{typeof block?.type === 'string' ? block.type : '自定义内容'}</summary>
      <pre>{JSON.stringify(block, null, 2)}</pre>
    </details>
  )
}

registerBlock('graph', Graph)
registerBlock('svg', Vector)
registerBlock('image', ({ block, knowledge }) => <Picture src={imageUrl(block.url, knowledge)} alt={block.alt} enlarge={knowledge} />)
registerBlock('markdown', ({ block, knowledge }) => (
  <Body text={block.text} components={knowledge ? knowledgeComponents : markdownComponents} />
))
registerBlock('math', ({ block }) => (
  <Body text={'$$\n' + (typeof block.latex === 'string' ? block.latex : '') + '\n$$'} />
))

export function Rich({ text, blocks, values, onChange, knowledge }) {
  return (
    <div className="rich">
      <Body text={text} components={knowledge ? knowledgeComponents : markdownComponents} />
      {Array.isArray(blocks) &&
        blocks.map((block, index) => {
          const Component = renderers.get(block?.type) ?? Other
          const id = typeof block?.id === 'string' ? block.id : String(index)
          return (
            <Component
              key={id}
              block={block}
              knowledge={knowledge}
              value={values?.[id]}
              readOnly={!!values && !onChange}
              onChange={onChange && ((next) => onChange({ ...values, [id]: next }))}
            />
          )
        })}
    </div>
  )
}
