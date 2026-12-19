import { useEffect, useLayoutEffect, useState } from 'react'
import mapExample from '../docs/examples/roadmap.json?raw'
import { bankExample } from '../shared/bankExample.js'
import { searchMaterials, topicsOf } from '../shared/topics'
import {
  BookOpen,
  ChevronRight,
  Clipboard,
  FileQuestionMark,
  FileText,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { api } from './api'
import { Modal } from './ui'
import { Rich } from './Rich'
import { MaterialEditor } from './MaterialEditor'
import { MakeCard } from './MakeCard'
import './library.css'

const roles = { owner: '所有者', editor: '编辑者', viewer: '阅读者' }

function CopyField({ title, value, notify }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      notify('已复制')
    } catch {
      notify('请选中文字后手动复制')
    }
  }
  return (
    <div className="field">
      {title}
      <div className="lib-inline">
        <input aria-label={title} value={value} readOnly onClick={(e) => e.target.select()} />
        <button className="btn" type="button" onClick={copy} aria-label={`复制${title}`}>
          <Clipboard size={16} />
        </button>
      </div>
    </div>
  )
}

export function SpaceManagement({ user, space, register, personalId, refresh, notify, onClose }) {
  // Load Agent access on demand. Keep both forms mounted after switching
  // so a newly issued token or invitation stays available until dismissal.
  const [tokens, setTokens] = useState(null)
  const [busy, setBusy] = useState(false)
  const canWrite = space.role !== 'viewer'
  const props = { user, space, personalId, refresh, notify, busy, setBusy, onClose }
  return (
    <Modal title="空间管理" onClose={busy ? undefined : onClose}>
      <div className="stack lib-manage" key={space.id}>
        <strong>{space.name}</strong>
        {user.guest ? (
          <>
            <p>登录或注册后，可以创建或加入共享空间，也可以让 Agent 导入资料。注册会保留当前的学习进度。</p>
            <button className="btn primary" onClick={register}>登录 / 注册</button>
          </>
        ) : (
          <>
            {canWrite && (
              <div className="segment" role="group" aria-label="空间管理选项">
                <button disabled={busy} className={!tokens ? 'current' : ''} aria-pressed={!tokens}
                  onClick={() => tokens && setTokens(false)}>成员与共享</button>
                <button disabled={busy} className={tokens ? 'current' : ''} aria-pressed={!!tokens}
                  onClick={() => setTokens(true)}>Agent 接入</button>
              </div>
            )}
            <Manage {...props} hidden={!!tokens && canWrite} />
            {canWrite && tokens !== null && <Manage {...props} tokenMode hidden={!tokens} />}
          </>
        )}
      </div>
    </Modal>
  )
}

function Manage({ user, space, personalId, refresh, notify, tokenMode, onClose, busy, setBusy, hidden }) {
  const [rows, setRows] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const base = '/spaces/' + space.id
  const endpoint = base + (tokenMode ? '/tokens' : '/members')

  useEffect(() => {
    api(endpoint)
      .then(setRows)
      .catch((e) => {
        setRows([])
        setError(e.message)
      })
  }, [endpoint])

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function add(event, path) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    run(async () => {
      const result = await api(path, data)
      if (result.token) {
        setRows((current) => [result, ...current])
        setCode(result.token)
      } else if (result.code) {
        setCode(result.code)
      } else {
        await refresh(result.id)
        onClose()
      }
    })
  }
  function remove(item, action) {
    if (!confirm(action + '？')) return
    run(async () => {
      await api(endpoint + '/' + item.id, undefined, 'DELETE')
      if (item.token === code) setCode('')
      setRows(rows.filter((row) => row.id !== item.id))
      if (!tokenMode && user.id === item.id) {
        await refresh(personalId)
        onClose()
      }
    })
  }

  return (
    <div hidden={hidden}>
      <div className="stack">
        {tokenMode ? (
          <>
            <p>令牌允许 Agent 读取和更新本空间的资料、上传图片。请求头使用 Authorization: Bearer {'<令牌>'}。</p>
            <CopyField title="批量导入地址" value={location.origin + '/api' + base + '/import'} notify={notify} />
            <form className="lib-inline" onSubmit={(e) => add(e, endpoint)}>
              <input name="name" placeholder="令牌名称" aria-label="令牌名称" maxLength={80} required />
              <button className="btn primary" disabled={busy || !rows}>
                创建令牌
              </button>
            </form>
            {code && <CopyField title="新令牌，仅显示一次" value={code} notify={notify} />}
          </>
        ) : (
          !space.personal &&
          space.role === 'owner' && (
            <>
              <form className="lib-inline" onSubmit={(e) => add(e, base + '/invite')}>
                <select aria-label="邀请权限" name="role">
                  <option value="viewer">可阅读与练习</option>
                  <option value="editor">可编辑资料</option>
                </select>
                <button className="btn primary" disabled={busy}>
                  生成邀请码
                </button>
              </form>
              {code && <CopyField title="邀请码，7 天内可使用一次" value={code} notify={notify} />}
            </>
          )
        )}
        {!rows && <p role="status">正在读取{tokenMode ? '令牌' : '成员'}…</p>}
        {rows?.length > 0 && (
          <div>
            {rows.map((item) => {
              const self = user.id === item.id
              const label = tokenMode ? '撤销' : self ? '退出' : '移除'
              const canRemove = tokenMode || (item.role !== 'owner' && (self || space.role === 'owner'))
              return (
                <div className="lib-member" key={item.id}>
                  <div>
                    {item.name}
                    {!tokenMode && item.username !== item.name && <small>{item.username}</small>}
                  </div>
                  <span>{tokenMode ? new Date(item.createdAt).toLocaleDateString() : roles[item.role]}</span>
                  {canRemove && (
                    <button
                      disabled={busy}
                      className="btn"
                      onClick={() => remove(item, label + '「' + (self ? space.name : item.name) + '」')}
                    >
                      {label}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {!tokenMode && (
          <>
            <strong>共享空间</strong>
            <form className="lib-inline" onSubmit={(e) => add(e, '/spaces')}>
              <input name="name" placeholder="空间名称" aria-label="空间名称" required maxLength={80} />
              <button className="btn" disabled={busy}>
                创建空间
              </button>
            </form>
            <form className="lib-inline" onSubmit={(e) => add(e, '/join')}>
              <input name="code" placeholder="邀请码" aria-label="邀请码" required />
              <button className="btn" disabled={busy}>
                加入空间
              </button>
            </form>
          </>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </div>
    </div>
  )
}

function ImportDialog({ base, reload, notify, onClose }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const input = JSON.parse(value)
      const saved = await api(base + '/import', Array.isArray(input) ? { items: input } : input)
      notify(`已导入 ${saved.items.length} 条资料`)
      reload()
      onClose()
    } catch (err) {
      setError(err instanceof SyntaxError ? 'JSON 格式有误' : err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="批量导入资料" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="field">
          选择 JSON 文件或粘贴资料数组，每批最多 200 条
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              e.target.files?.[0]
                ?.text()
                .then(setValue)
                .catch(() => setError('无法读取文件'))
            }}
          />
        </label>
        {!value.trim() && (
          <div className="row wrap">
            <button type="button" className="link" onClick={() => setValue(mapExample)}>
              填入学习地图示例 · 高中函数专题
            </button>
            <button type="button" className="link" onClick={() => setValue(JSON.stringify([...bankExample].reverse(), null, 2))}>
              填入题库示例 · 数学、语文、英语
            </button>
          </div>
        )}
        <textarea
          rows={10}
          aria-label="资料数组"
          required
          placeholder={'[{"title":"功的定义","subject":"物理","type":"教材","body":"$W=Fs$"}]'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <button className="btn primary" disabled={busy}>
          导入当前空间
        </button>
      </form>
    </Modal>
  )
}

function MapDescription({ value }) {
  const text = values => values.filter(v => typeof v === 'string' && v.trim()).join(' · ')
  const { topic, goal, stage, book, chapter, parent, prerequisites, aliases, ...extra } = value
  const names = Array.isArray(prerequisites)
    ? prerequisites.map(p => typeof p === 'string' ? p : text([p?.stage, p?.topic])).filter(Boolean)
    : []
  return (
    <div className="lib-map-description">
      <b>{text(['学习地图', topic])}</b>
      <small className="muted">{text([stage, book, chapter])}</small>
      {typeof goal === 'string' && goal && <Rich text={goal} />}
      {typeof parent === 'string' && parent && <small>上位知识点　{parent}</small>}
      {!!names.length && <small>前置知识点　{names.join('、')}</small>}
      {Array.isArray(aliases) && aliases.length > 0 && <small>别名　{text(aliases)}</small>}
      {Object.keys(extra).length > 0 && <pre>{JSON.stringify(extra, null, 2)}</pre>}
    </div>
  )
}

export function Preview({ item, onClose, practice, edit, remove, ask, teach, onCardSaved, ready }) {
  const [card, setCard] = useState('')
  const [notice, setNotice] = useState('')
  const q = item.question
  const meta = Object.entries(item.meta).filter(([key]) => key !== 'order')
  return (
    <Modal wide title={item.title} onClose={onClose}>
      <div className="stack lib-preview">
        <span className="muted">
          {[item.subject, item.type, q?.kind, ...item.tags].filter(Boolean).join(' · ')}
        </span>
        {(item.body || item.blocks?.length > 0) && <Rich knowledge text={item.body} blocks={item.blocks} />}
        {q && (
          <>
            <Rich text={q.prompt} blocks={q.blocks} />
            {q.options?.map((option, i) => (
              <div className="lib-inline" key={i}>
                <b>{String.fromCharCode(65 + i)}.</b>
                <Rich text={option} />
              </div>
            ))}
            <details>
              <summary>参考答案与解析</summary>
              <Rich text={Array.isArray(q.answer) ? q.answer.join('、') : q.answer} />
              <Rich text={q.solution} />
            </details>
          </>
        )}
        {meta.map(([key, value]) => key === 'roadmap' && value && typeof value === 'object' && !Array.isArray(value) ? (
          <MapDescription key={key} value={value} />
        ) : (
          <div key={key}>
            <b>{key}</b>
            {typeof value === 'string' ? <Rich text={value} /> : <pre>{JSON.stringify(value, null, 2)}</pre>}
          </div>
        ))}
        <div className="lib-actions">
          {teach && <button className="btn" onClick={() => teach(item)}>AI 新课</button>}
          {ask && (
            <button className="btn" onClick={() => ask(item)}>
              问 AI
            </button>
          )}
          {q && practice && (
            <button className="btn primary" onClick={() => practice(item)}>
              练这道题
            </button>
          )}
          <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setCard('editing')}>
            <Layers size={16} />制成记忆卡
          </button>
          {ready && <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setCard('ai')}>
            <Sparkles />AI 制卡
          </button>}
          {edit && (
            <>
              <button className="btn" onClick={edit}>
                <Pencil size={15} />
                编辑
              </button>
              <button className="btn" onClick={remove}>
                <Trash2 size={15} />
                删除
              </button>
            </>
          )}
        </div>
        {notice && <small className="muted" role="status">{notice}，可在「学习 → 记忆卡片」中复习。</small>}
      </div>
      {card && <MakeCard item={item} spaceId={item.spaceId} material ready={ready} generate={card === 'ai'}
        onClose={() => setCard('')} onSaved={message => {
          setCard('')
          setNotice(message || '已保存记忆卡')
          onCardSaved?.()
        }} />}
    </Modal>
  )
}

export function Library({ space, user, places, practice, notify, ask, teach, ready }) {
  const placeKey = user.id + '/' + space.id
  const [place] = useState(() => places.get(placeKey) || {})
  const [entries, setEntries] = useState(null)
  const [search, setSearch] = useState(place.search || '')
  const [subject, setSubject] = useState(place.subject || '')
  const [type, setType] = useState(place.type || '')
  const [dialog, setDialog] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(place.limit || 60)
  const base = '/spaces/' + space.id
  const canWrite = space.role !== 'viewer'
  const loaded = !!entries
  useLayoutEffect(() => {
    if (!loaded) return
    window.scrollTo(0, place.scrollY || 0)
    const remember = () => { place.scrollY = window.scrollY }
    window.addEventListener('scroll', remember)
    return () => window.removeEventListener('scroll', remember)
  }, [loaded, place])
  useEffect(() => {
    Object.assign(place, { search, subject, type, limit })
    places.set(placeKey, place)
  }, [places, placeKey, place, search, subject, type, limit])

  async function load() {
    try {
      const list = await api(base + '/materials')
      setSubject(value => list.some(m => m.subject === value) ? value : '')
      setType(value => list.some(m => m.type === value) ? value : '')
      setEntries(list)
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    load()
  }, [base])
  function close() {
    setDialog('')
  }
  function open(item) {
    setSelected(item)
    setDialog('preview')
  }
  function start(item) {
    close()
    practice(item)
  }
  async function remove() {
    if (!confirm(`从「${space.name}」删除「${selected.title}」？`)) return
    try {
      await api(`${base}/materials/${selected.id}?revision=${selected.revision}`, undefined, 'DELETE')
      close()
    } catch (e) {
      notify(e.message)
    }
    load()
  }

  const items = entries || []
  const types = [...new Set(items.map((m) => m.type))]
  const subjects = [...new Set(items.map((m) => m.subject).filter(Boolean))]
  const query = search.trim()
  const results = searchMaterials(items, query).filter(
    (m) => (!type || type === m.type) && (!subject || subject === m.subject)
  )
  return (
    <div className="lib-root">
      <div className="lib-head">
        <h1>知识库</h1>
        {canWrite && (
          <div className="lib-actions">
            <button className="btn" onClick={() => setDialog('import')}>
              <Upload size={16} />
              批量导入
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setSelected(null)
                setDialog('editor')
              }}
            >
              <Plus size={17} />
              添加资料
            </button>
          </div>
        )}
      </div>
      <div className="lib-filters">
        <label className="lib-search">
          <Search size={17} />
          <input
            type="search"
            placeholder="搜索标题、内容或标签"
            aria-label="搜索知识库"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select aria-label="筛选学科" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">全部学科</option>
          {subjects.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select aria-label="筛选类型" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">全部类型</option>
          {types.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <section className="lib-results">
        {error && (
          <div className="lib-empty error">
            {error}
            <button className="btn" onClick={load}>
              重试
            </button>
          </div>
        )}
        {!error && (!entries || !results.length) && (
          <div className="lib-empty">
            <BookOpen size={32} />
            {!entries ? '正在读取资料…' : !entries.length ? '这个空间还没有资料' : '没有找到匹配的资料'}
          </div>
        )}
        {results.length > 0 && (
          <div className="lib-result lib-captions">
            <div>资料（{results.length}）</div>
            <div>学科</div>
            <div>类型</div>
            <div>知识点与标签</div>
          </div>
        )}
        {results.slice(0, limit).map((m) => (
          <div className="lib-result" key={m.id}>
            <button className="lib-item" onClick={() => open(m)}>
              {m.question ? <FileQuestionMark size={21} /> : <FileText size={21} />}
              <span>
                {m.title}
                <small>{[m.subject, m.type, m.question?.kind].filter(Boolean).join(' · ')}</small>
              </span>
            </button>
            <span>{m.subject || '—'}</span>
            <span>{[m.type, m.question?.kind].filter(Boolean).join(' · ')}</span>
            <span>{topicsOf(m).join('、') || '—'}</span>
            <button className="lib-go" onClick={() => (m.question ? start(m) : open(m))}>
              {m.question ? '练习' : '查看'}
              <ChevronRight size={15} />
            </button>
          </div>
        ))}
        {results.length > limit && (
          <button className="btn lib-more" onClick={() => setLimit(limit + 60)}>
            加载更多
          </button>
        )}
      </section>
      {dialog === 'preview' && (
        <Preview
          item={selected}
          ready={ready}
          practice={start}
          ask={ask}
          teach={teach}
          onClose={close}
          edit={canWrite && (() => setDialog('editor'))}
          remove={remove}
        />
      )}
      {dialog === 'editor' && (
        <MaterialEditor
          item={selected}
          entries={items}
          spaceId={space.id}
          types={types}
          subjects={subjects}
          onClose={close}
          onSave={(saved) => {
            open(saved)
            load()
          }}
        />
      )}
      {dialog === 'import' && <ImportDialog base={base} reload={load} onClose={close} notify={notify} />}
    </div>
  )
}
