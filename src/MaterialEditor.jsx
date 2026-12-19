import { AIActivity } from './AIActivity'
import { TopicPicker } from './TopicPicker'
import { SuggestInput, stages } from './SuggestInput'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChartSpline, Eye, ImagePlus, Images, ListTree, Pencil, Plus, Sparkles, TableCellsMerge, Trash2, X } from 'lucide-react'
import { api } from './api'
import { EditorModal } from './ui'
import { Rich } from './Rich'
import { defaultRange, domain } from './Graph'
import { skillOf, topicsOf } from '../shared/topics'

const presets = {
  单选题: 'single',
  多选题: 'multiple',
  填空题: 'blanks',
  作图题: 'ink',
  抄写题: 'ink',
  默写题: 'text',
  解答题: 'text',
}
const modes = { single: '单选', multiple: '多选', blanks: '逐空填写', text: '自由输入', ink: '手写绘图' }
const format = (data) => JSON.stringify(data, null, 2)
const lines = (text) =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

function readImage(file) {
  if (file.size > 12 * 1024 * 1024) throw Error('图片最大为 12 MiB')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(Error('无法读取图片'))
    reader.readAsDataURL(file)
  })
}

function LibraryImages({ entries, append }) {
  const [query, setQuery] = useState('')
  const images = useMemo(() => {
    const found = new Map()
    for (const entry of entries) {
      const urls = JSON.stringify(entry).match(/\/api\/assets\/[0-9a-f-]{36}/g) || []
      for (const url of urls) {
        const block = [...(entry.blocks || []), ...(entry.question?.blocks || [])].find((b) => b.url === url)
        const alt = typeof block?.alt === 'string' ? block.alt : entry.title
        const terms = [entry.title, entry.subject, ...entry.tags, alt]
        if (terms.some((t) => t.toLowerCase().includes(query.trim().toLowerCase()))) {
          found.set(url, { type: 'image', url, alt })
        }
      }
    }
    return [...found.values()]
  }, [entries, query])
  return (
    <>
      <input
        type="search"
        placeholder="按标题、学科、标签或图片说明筛选"
        aria-label="筛选图片"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {images.length ? (
        <div className="lib-images">
          {images.map((block) => (
            <button type="button" key={block.url} onClick={() => append(block)}>
              <img src={block.url} alt="" loading="lazy" />
              <span>{block.alt || '选择图片'}</span>
            </button>
          ))}
        </div>
      ) : (
        <small className="muted">{query ? '没有匹配的图片' : '当前知识库还没有上传的图片'}</small>
      )}
    </>
  )
}

const axes = ['x', 'y']
function rangeError(block) {
  const invalid = axes.find((axis) => block[axis] !== undefined && !domain(block[axis], null))
  return invalid ? `${invalid} 轴上下限的绝对值需小于 10⁹，上限至少比下限大 0.00001` : ''
}

function GraphControls({ block, update }) {
  const error = rangeError(block)
  return (
    <div className="lib-graph-controls">
      <b>{block.interactive === true ? '初始坐标范围' : '固定坐标范围'}</b>
      {axes.map((axis) => {
        const range = block[axis] === undefined ? defaultRange[axis] : block[axis]
        function bound(index, name) {
          return (
            <input
              type="number"
              step="any"
              aria-label={`${axis} 轴${name}`}
              aria-invalid={!domain(range, null)}
              value={Number.isFinite(range?.[index]) ? range[index] : ''}
              onChange={(e) => {
                const pair = [range?.[0], range?.[1]]
                pair[index] = e.target.valueAsNumber
                update({ ...block, [axis]: pair })
              }}
            />
          )
        }
        return (
          <div key={axis} className="lib-inline">
            <span>{axis} 轴</span>
            {bound(0, '下限')}至{bound(1, '上限')}
          </div>
        )
      })}
      {error && <small className="error">{error}</small>}
      <label className="lib-inline">
        <input
          type="checkbox"
          checked={block.interactive === true}
          onChange={(e) => update({ ...block, interactive: e.target.checked })}
        />
        允许平移、缩放和取值
      </label>
      <label className="field">
        图像描述（供读屏）
        <textarea
          rows={2}
          placeholder="描述图上可见的特征，避免透露答案"
          value={typeof block.alt === 'string' ? block.alt : ''}
          onChange={(e) => update({ ...block, alt: e.target.value })}
        />
      </label>
    </div>
  )
}

const tableTemplate = [
  '```table',
  '{',
  '  "caption": "纯净物的分类",',
  '  "rows": [',
  '    [{"text":"类别","header":"col","rowSpan":2}, {"text":"示例","header":"col","colSpan":2}],',
  '    [{"text":"名称","header":"col"}, {"text":"化学式","header":"col"}],',
  '    [{"text":"单质","header":"row"}, "氧气", "O₂"],',
  '    [{"text":"化合物","header":"row"}, "水", "H₂O"]',
  '  ]',
  '}',
  '```',
].join('\n')

const classificationTemplate = '```classification\n- 物质\n  - 纯净物\n    - 单质\n    - 化合物\n  - 混合物\n```'

function BodyEditor({ initial }) {
  const field = useRef(null)
  const [preview, setPreview] = useState(null)
  const editing = preview === null

  function insert(template) {
    const el = field.current
    const at = el.selectionEnd
    const before = el.value.slice(0, at)
    const after = el.value.slice(at)
    const start = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
    const end = after.startsWith('\n') ? '\n' : '\n\n'
    el.setRangeText(start + template + end, at, at, 'end')
    el.focus()
  }

  return (
    <div className="lib-body-editor">
      <div className="lib-actions">
        {editing && (
          <>
            <button type="button" className="btn" title="插入合并单元格表格模板" onClick={() => insert(tableTemplate)}>
              <TableCellsMerge />插入表格
            </button>
            <button type="button" className="btn" title="插入大括号分类图模板" onClick={() => insert(classificationTemplate)}>
              <ListTree />插入分类图
            </button>
          </>
        )}
        <button type="button" className="btn" onClick={() => setPreview(editing ? field.current.value : null)}>
          {editing ? <><Eye />预览</> : <><Pencil />编辑</>}
        </button>
      </div>
      <textarea
        ref={field}
        hidden={!editing}
        name="body"
        aria-label="正文"
        rows={7}
        placeholder="支持 Markdown 和 $公式$"
        defaultValue={initial}
      />
      {!editing && (
        <section aria-label="正文预览">
          {preview.trim() ? <Rich knowledge text={preview} /> : <span className="muted">正文为空</span>}
        </section>
      )}
    </div>
  )
}

function BlockEditor({ spaceId, entries, value, update, run, knowledge }) {
  const [tool, setTool] = useState('')
  const [description, setDescription] = useState('')
  const [expression, setExpression] = useState('')
  let blocks
  try {
    blocks = JSON.parse(value)
  } catch {
    /* Allow incomplete JSON while editing. */
  }
  const valid = Array.isArray(blocks) && blocks.every((block) => typeof block?.type === 'string')

  function append(block) {
    update(format([...blocks, block]))
    setTool('')
  }

  function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    run('正在上传图片…', async () => {
      const dataUrl = await readImage(file)
      const { url } = await api(`/spaces/${spaceId}/assets`, { dataUrl })
      append({ type: 'image', url, alt: file.name })
    })
  }

  function generate() {
    run(<AIActivity>正在生成图片</AIActivity>, async () => {
      const { url } = await api('/ai/image', { spaceId, prompt: description })
      append({ type: 'image', url, alt: description })
      setDescription('')
    })
  }

  return (
    <div className="lib-content-tools">
      {valid && (
        <>
          <div className="lib-actions">
            <label className="btn lib-upload">
              <ImagePlus size={15} />
              上传图片
              <input type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={upload} />
            </label>
            <button className="btn" type="button" onClick={() => setTool(tool === 'library' ? '' : 'library')}>
              <Images size={15} />
              知识库图片
            </button>
            <button className="btn" type="button" onClick={() => setTool(tool === 'graph' ? '' : 'graph')}>
              <ChartSpline size={15} />
              函数图像
            </button>
            <button className="btn" type="button" onClick={() => setTool(tool === 'ai' ? '' : 'ai')}>
              <Sparkles size={15} />
              AI 生图
            </button>
          </div>
          {tool === 'library' && <LibraryImages entries={entries} append={append} />}
          {tool === 'graph' && (
            <div className="lib-inline">
              <span>y =</span>
              <input
                aria-label="函数表达式"
                placeholder="(x-1)^2-4"
                value={expression}
                onChange={(e) => setExpression(e.target.value)}
              />
              <button
                type="button"
                disabled={!expression.trim()}
                className="btn"
                onClick={() => {
                  append({ type: 'graph', expression, ...defaultRange, interactive: false })
                  setExpression('')
                }}
              >
                添加图像
              </button>
            </div>
          )}
          {tool === 'ai' && (
            <>
              <div className="lib-inline">
                <input
                  aria-label="图片描述"
                  placeholder="描述图片的内容和标注"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <button type="button" disabled={!description.trim()} className="btn" onClick={generate}>
                  生成图片
                </button>
              </div>
              <small className="muted">生图使用设置中的 API Key，用量由 OpenAI 计费。</small>
            </>
          )}
          {blocks.map((block, index) => (
            <div key={index} className="lib-block-preview">
              <Rich
                key={block.type === 'graph' ? JSON.stringify([block.x, block.y, block.interactive]) : undefined}
                blocks={[block]}
                knowledge={knowledge}
              />
              {block.type === 'graph' && (
                <GraphControls block={block} update={(next) => update(format(blocks.with(index, next)))} />
              )}
              <button
                type="button"
                aria-label="移除内容块"
                className="btn"
                onClick={() => update(format(blocks.filter((_, i) => i !== index)))}
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </>
      )}
      <details>
        <summary>编辑内容块 JSON</summary>
        <textarea
          aria-label="内容块 JSON"
          value={value}
          onChange={(e) => update(e.target.value)}
          rows={5}
          spellCheck={false}
        />
      </details>
      {!valid && <small className="error">内容块需要是带 type 字段的对象数组。</small>}
    </div>
  )
}

function jsonField(text, label) {
  try {
    return JSON.parse(text)
  } catch {
    throw Error(`${label} JSON 格式无效`)
  }
}

function readBlocks(text, label) {
  const blocks = jsonField(text, label)
  if (!Array.isArray(blocks)) throw Error(label + '需要是数组')
  for (const block of blocks) {
    if (block?.type !== 'graph') continue
    const error = rangeError(block)
    if (error) throw Error(label + ' · ' + error)
  }
  return blocks
}

function MapFields({ meta, setMeta, entries, subject, setSubject, spaceId }) {
  const suggestions = useMemo(() => entries.flatMap(topicsOf), [entries])
  const parents = useMemo(() => entries
    .filter(item => item.subject === subject.trim())
    .map(skillOf)
    .flatMap(skill => [skill.topic, ...skill.prerequisites.map(p => p.topic)]), [entries, subject])
  let data
  try {
    data = JSON.parse(meta)
  } catch {
    return <small>请先检查扩展属性的 JSON 格式。</small>
  }
  const map = data?.roadmap ?? {}
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      typeof map !== 'object' || Array.isArray(map) ||
      map.prerequisites != null && !Array.isArray(map.prerequisites))
    return <small>请在扩展属性里编辑自定义格式。</small>
  const prerequisites = map.prerequisites ?? []
  const set = (key, value) => setMeta(format({ ...data, roadmap: { ...map, [key]: value } }))
  const text = value => typeof value === 'string' ? value : ''
  function browse(value, update, getValue) {
    return <TopicPicker spaceId={spaceId} subject={subject} fixedSubject={!!subject.trim()} value={value}
      getValue={getValue} onPick={(name, topic) => {
        if (!subject.trim()) setSubject(name)
        update(topic)
      }} />
  }
  function parentChoice(node, index) {
    const topic = text(map.topic).trim()
    for (let current = node; current; current = index.get(current.parentId)?.node) {
      if (current.topic === topic || current.aliases.includes(topic)) return
    }
    return node.topic
  }
  function field(key, label, placeholder, list) {
    return (
      <label className="field">
        {label}
        {list ? <SuggestInput items={list} value={text(map[key])} placeholder={placeholder}
          onValueChange={value => set(key, value)} />
          : <input value={text(map[key])} placeholder={placeholder} onChange={e => set(key, e.target.value)} />}
      </label>
    )
  }
  return (
    <div className="lib-map-fields">
      <div className="lib-map-pair">
        <div>
          {field('topic', '主知识点', '默认用第一个标签', suggestions)}
          {browse(text(map.topic), topic => set('topic', topic))}
        </div>
        {field('stage', '学段', '可自定义', stages)}
        {field('book', '教材或教辅', '如 高中数学必修一')}
        <label className="field">教材目录（每行一级）
          <textarea rows={3} value={Array.isArray(map.chapterPath) ? map.chapterPath.join('\n') : text(map.chapter)}
            placeholder={'第三章 函数\n第一节 函数的概念'}
            onBlur={e => {
              const chapterPath = e.target.value.split('\n').map(part => part.trim()).filter(Boolean)
              if (Array.isArray(map.chapterPath) && chapterPath.join('\n') !== e.target.value) set('chapterPath', chapterPath)
            }}
            onChange={e => {
              const chapterPath = e.target.value.split('\n')
              const chapter = chapterPath.map(part => part.trim()).filter(Boolean).join(' · ')
              setMeta(format({ ...data, roadmap: { ...map, chapter, chapterPath } }))
            }} />
        </label>
      </div>
      <div>
        {field('parent', '上位知识点', '本知识点属于哪个同学科考点', parents.filter(name => name !== text(map.topic).trim()))}
        {browse(text(map.parent), parent => set('parent', parent), parentChoice)}
      </div>
      {field('goal', '学习要求', '可填写课标要求或本节目标')}
      {prerequisites.map((p, i) => {
        const ref = typeof p === 'string' ? { topic: p } : p ?? {}
        const update = patch => set('prerequisites', prerequisites.with(i, { ...ref, ...patch }))
        return (
          <div key={i} className="lib-map-prerequisite">
            <div>
              <SuggestInput aria-label={'前置知识点 ' + (i + 1)} items={suggestions} placeholder="前置知识点"
                value={text(ref.topic)} onValueChange={topic => update({ topic })} />
              {browse(text(ref.topic), topic => update({ topic }))}
            </div>
            <SuggestInput aria-label={'前置学段 ' + (i + 1)} items={stages} placeholder="学段"
              value={text(ref.stage)} onValueChange={stage => update({ stage })} />
            <button type="button" className="iconBtn" aria-label={'删除前置知识点 ' + (i + 1)}
              onClick={() => set('prerequisites', prerequisites.filter((_, j) => i !== j))}><X /></button>
          </div>
        )
      })}
      <button type="button" className="link" onClick={() => set('prerequisites', [...prerequisites, { topic: '' }])}>
        <Plus size={16} /> 添加前置知识点
      </button>
      <small className="muted">上位知识点需已在地图中。前置知识点是学习本考点所需的基础，可跨学段。</small>
    </div>
  )
}

export function MaterialEditor({ item, entries, spaceId, types, subjects, onClose, onSave }) {
  const q = item?.question
  const [exercise, setExercise] = useState(Boolean(q))
  const [type, setType] = useState(item?.type || '')
  const [kind, setKind] = useState(q?.kind || '单选题')
  const [mode, setMode] = useState(q?.mode || 'single')
  const [blocks, setBlocks] = useState(format(item?.blocks || []))
  const [questionBlocks, setQuestionBlocks] = useState(format(q?.blocks || []))
  const [meta, setMeta] = useState(format(item?.meta ?? {}))
  const [subject, setSubject] = useState(item?.subject || '')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const answer = Array.isArray(q?.answer) ? q.answer.join('\n') : q?.answer
  const choice = mode === 'single' || mode === 'multiple'
  const originalOptions = q?.options?.join('\n')
  const form = useRef()
  const initial = useRef()
  function draft() {
    // Include temporarily disabled question fields and edits made by the block tools.
    const fields = Array.from(form.current.elements).filter(el => el.name).map(el => el.value)
    return JSON.stringify([fields, exercise, kind, mode, blocks, questionBlocks])
  }
  useLayoutEffect(() => { initial.current = draft() }, [])

  async function run(message, action) {
    setError('')
    setBusy(message)
    try {
      await action()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    run('正在保存…', async () => {
      const data = {
        ...item,
        title: values.title,
        type: values.type || (exercise ? '练习题' : '知识笔记'),
        subject: values.subject,
        tags:
          values.tags === item?.tags.join('，')
            ? item.tags
            : values.tags
                .split(/[,，]/)
                .map((t) => t.trim())
                .filter(Boolean),
        body: values.body,
        blocks: readBlocks(blocks, '正文内容块'),
        meta: jsonField(values.meta, '扩展属性'),
      }
      if (exercise) {
        let result = mode === q?.mode && values.answer === answer ? q.answer : values.answer
        if (mode === 'single') result = values.answer.trim().toUpperCase()
        if (mode === 'multiple')
          result = values.answer
            .toUpperCase()
            .replace(/[\s,，、]/g, '')
            .split('')
        if (mode === 'blanks' && !Array.isArray(result)) result = lines(result)
        data.question = {
          ...q,
          kind,
          mode,
          level: values.level,
          prompt: values.prompt,
          blocks: readBlocks(questionBlocks, '题目内容块'),
          answer: result,
          solution: values.solution,
          blankCount: mode === 'blanks' ? result.length : undefined,
        }
        if (choice && values.options !== originalOptions) data.question.options = lines(values.options)
        if (!choice && mode !== q?.mode) delete data.question.options
      }
      const base = '/spaces/' + spaceId + '/materials'
      const saved = item ? await api(base + '/' + item.id, data, 'PUT') : await api(base, data)
      onSave(saved)
    })
  }

  return (
    <EditorModal wide title={item ? '编辑资料' : '添加资料'} onClose={busy ? undefined : onClose}
      hasChanges={() => draft() !== initial.current}>
      <form className="lib-editor" ref={form} onSubmit={submit}>
        <fieldset disabled={!!busy}>
          <div className="lib-identity">
            <label className="field">
              标题
              <input name="title" required maxLength={200} defaultValue={item?.title} />
            </label>
            <label className="field">
              资料类型
              <SuggestInput name="type" value={type}
                items={[...types, '课标要求', '教材知识', '练习题', '补充笔记', '图示']}
                placeholder={exercise ? '练习题' : '知识笔记'}
                onValueChange={value => {
                  setType(value)
                  if (value === '练习题') setExercise(true)
                }} />
            </label>
            <label className="field">
              学科
              <SuggestInput items={subjects} name="subject" value={subject} onValueChange={setSubject} />
            </label>
          </div>
          <div className="lib-tags">
            <label className="field">
              标签
              <input name="tags" placeholder="用逗号分隔" defaultValue={item?.tags.join('，')} />
            </label>
            {!q && (
              <label className="lib-inline">
                <input type="checkbox" checked={exercise} onChange={(e) => setExercise(e.target.checked)} />
                加入题库
              </label>
            )}
          </div>
          <details>
            <summary>学习地图 · 层级与前置关系</summary>
            <MapFields {...{ meta, setMeta, entries, subject, setSubject, spaceId }} />
          </details>
          <fieldset className="lib-question-fields" hidden={!exercise} disabled={!exercise}>
            <div className="lib-pair">
              <label className="field">
                题型
                <SuggestInput items={Object.keys(presets)} value={kind}
                  onValueChange={value => {
                    setKind(value)
                    if (Object.hasOwn(presets, value)) setMode(presets[value])
                  }} />
              </label>
              <label className="field">
                作答方式
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  {Object.entries(modes).map(([value, title]) => (
                    <option key={value} value={value}>
                      {title}
                    </option>
                  ))}
                  {q && !Object.hasOwn(modes, q.mode) && <option>{q.mode}</option>}
                </select>
              </label>
              <label className="field">
                难度
                <select name="level" defaultValue={q?.level || '中等'}>
                  {[...new Set(['基础', '中等', '进阶', q?.level])].filter(Boolean).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              题干
              <textarea name="prompt" rows={3} defaultValue={q?.prompt} placeholder="支持 Markdown 和 $公式$" />
            </label>
            <BlockEditor
              entries={entries}
              value={questionBlocks}
              update={setQuestionBlocks}
              spaceId={spaceId}
              run={run}
            />
            <div hidden={!choice}>
              <label className="field">
                选项（每行一个，自动编号）
                <textarea name="options" rows={4} defaultValue={originalOptions} />
              </label>
            </div>
            <div className="lib-answers">
              <label className="field">
                参考答案{mode === 'blanks' ? '（每空一行）' : choice ? '（填写选项字母）' : ''}
                <textarea name="answer" rows={3} defaultValue={answer} />
              </label>
              <label className="field">
                解析
                <textarea name="solution" rows={3} defaultValue={q?.solution} />
              </label>
            </div>
          </fieldset>
          <details open={!exercise || Boolean(item?.body || item?.blocks?.length)}>
            <summary>{exercise ? '补充资料' : '正文'}</summary>
            <BodyEditor initial={item?.body} />
            <BlockEditor knowledge entries={entries} value={blocks} update={setBlocks} spaceId={spaceId} run={run} />
          </details>
          <details>
            <summary>扩展属性 JSON</summary>
            <textarea
              aria-label="扩展属性"
              name="meta"
              rows={4}
              value={meta}
              onChange={e => setMeta(e.target.value)}
              spellCheck={false}
            />
          </details>
        </fieldset>
        <div className="lib-save">
          {error && (
            <span role="alert" className="error">
              {error}
            </span>
          )}
          <button type="submit" className="btn primary" disabled={!!busy}>
            {busy || '保存资料'}
          </button>
        </div>
      </form>
    </EditorModal>
  )
}
