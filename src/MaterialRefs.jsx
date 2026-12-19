import { useState } from 'react'
import { searchMaterials } from '../shared/topics'
import { BookOpen, X } from 'lucide-react'
import { Modal } from './ui'

const limit = 8

function Picker({ materials, initial, close, apply, search }) {
  const [ids, setIds] = useState(initial)
  const [filter, setFilter] = useState('')
  const [automatic, setAutomatic] = useState(search)
  const key = filter.trim()
  const matches = searchMaterials(materials, key)
  return (
    <Modal title="引用知识库" onClose={close}>
      <div
        className="stack ref-picker"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault()
        }}
      >
        {search !== undefined && (
          <div>
            <label className="row ref-search">
              <input
                type="checkbox"
                checked={automatic}
                aria-describedby="ref-search-hint"
                onChange={(e) => setAutomatic(e.target.checked)}
              />
              按问题搜索当前空间
            </label>
            <small id="ref-search-hint" className="muted">
              仅检索本空间。AI 可按需换词补查一次，可能多调用一次模型。
            </small>
          </div>
        )}
        <input
          type="search"
          aria-label="搜索资料"
          placeholder="搜索标题、学科、标签或内容"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="ref-list">
          {matches.slice(0, 100).map((m) => {
            const picked = ids.includes(m.id)
            return (
              <label className="row" key={m.id}>
                <input
                  type="checkbox"
                  checked={picked}
                  disabled={!picked && ids.length >= limit}
                  onChange={() => setIds(picked ? ids.filter((id) => id !== m.id) : [...ids, m.id])}
                />
                <span>
                  {m.title}
                  <small>{[m.subject, m.type, ...m.tags].filter(Boolean).join(' · ')}</small>
                </span>
              </label>
            )
          })}
          {!matches.length && <p className="muted">{key ? '没有找到匹配资料' : '这个空间还没有资料'}</p>}
          {matches.length > 100 && <small className="muted">显示前 100 条，输入关键词可缩小范围。</small>}
        </div>
        <div className="row spread">
          <small className="muted">
            指定资料 {ids.length} / {limit}
          </small>
          <button className="btn primary" type="button" onClick={() => apply(ids, automatic)}>
            确定
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function useMaterialRefs(materials, initial = [], search, setSearch) {
  const [ids, setIds] = useState(initial)
  const [picking, setPicking] = useState(false)
  const selected = ids.map((id) => materials.find((m) => m.id === id) ?? { id, title: '资料已移除' })
  const tags = selected.length > 0 && (
    <div className="ref-tags">
      {selected.map(({ id, title }) => (
        <button
          type="button"
          key={id}
          aria-label={'取消引用 ' + title}
          title={'取消引用 ' + title}
          onClick={() => setIds(ids.filter((key) => key !== id))}
        >
          <BookOpen size={14} />
          <span>{title}</span>
          <X size={14} />
        </button>
      ))}
    </div>
  )
  const picker = (
    <>
      <button
        className={'ref-button' + (search || ids.length ? ' active' : '')}
        type="button"
        title="引用当前空间的知识库"
        aria-label="引用知识库"
        onClick={() => setPicking(true)}
      >
        <BookOpen size={17} />
        {search ? '自动检索' : '知识库'}
      </button>
      {picking && (
        <Picker
          materials={materials}
          initial={ids}
          search={search}
          close={() => setPicking(false)}
          apply={(ids, automatic) => {
            setIds(ids)
            setSearch?.(automatic)
            setPicking(false)
          }}
        />
      )}
    </>
  )
  return { ids, selected, setIds, picker, tags, openPicker: () => setPicking(true) }
}
