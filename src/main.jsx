import { AIOverlayProvider, useAIOverlay } from './AIOverlay'
import { AIActivity } from './AIActivity'
import { TopicInput, MixOptions, CombinedKind } from './TopicInput'
import { TopicPicker } from './TopicPicker'
import { SuggestInput } from './SuggestInput'
import React, { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { Monitor, Sun, Moon, MoonStar } from 'lucide-react'
import { useDark, setTheme, useThemeSetting } from './theme'
import {
  BookOpen,
  Info,
  ChartNoAxesCombined,
  ChevronDown,
  UserRound,
  Settings,
  Check,
  UsersRound,
  House,
  LogOut,
  RefreshCw,
  Server,
  X,
  ArrowRight,
  Layers,
  Sparkles,
  ListChecks,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import { api, identify } from './api'
import { Modal, sourceLabels, adaptiveEndLabel } from './ui'
import { defaultLimit, mainGoal, repairGoal, repairLimit } from '../shared/adaptive'
import {
  aliasResolver, canUseTopicCatalog, catalogBatches, usesTopicCatalog, skillOf,
  topicKey, topicsOf, practiceTopics, topicSelection, bankScope, combinedLimit, combinedModes,
} from '../shared/topics'
import { Assistant } from './Assistant'
import { useMaterialRefs } from './MaterialRefs'
import { useAttachments } from './Attachments'
import { Library, Preview, SpaceManagement } from './Library'
import { AISettings, ChatGPTSignIn } from './AISettings'
import { Practice } from './Practice'
import { Report } from './Report'
import { PracticeHome } from './PracticeHome'
import { History } from './History'
import { pages, titles, sectionFor, SectionNav } from './Navigation'
import { WeekPlan } from './WeekPlan'
import { layoutSummary } from '../shared/questionBlueprint'
import { maxWorksheetCount } from '../shared/worksheet'
import { usePageHistory } from './usePageHistory'
import { clearPracticeScene, editablePractice, practiceScene, readPracticeScene, restorePracticeScene } from './practiceScene'

const native = window.webkit?.messageHandlers?.learnOS
if (native) document.documentElement.dataset.ipad = ''

const StudyTrends = lazy(() => import('./StudyTrends').then(module => ({ default: module.StudyTrends })))
const MistakeCauses = lazy(() => import('./MistakeCauses'))
const MemoryCards = lazy(() => import('./MemoryCards'))
const Lessons = lazy(() => import('./Lessons'))

function Review({ page, sessions, navigate, ...actions }) {
  const records = useMemo(() => sessions.flatMap(session =>
    session.items.map((item, position) => ({ ...item, session, position }))
  ), [sessions])
  const mistakes = page === 'mistakes'
  return (
    <div className="report">
      <div className="row spread">
        <h1>{mistakes ? '错题列表' : '学习记录'}</h1>
        {mistakes && <button className="btn" onClick={() => navigate('causes')}>
          <ChartNoAxesCombined />错因分析
        </button>}
      </div>
      <History mode={mistakes ? 'mistakes' : 'records'} records={records} {...actions} />
    </div>
  )
}

function App() {
  const dark = useDark()
  const theme = useThemeSetting()
  const [account, setAccount] = useState()
  const [spaceId, setSpaceId] = useState()
  const [page, setPage] = useState('dashboard')
  const [visit, setVisit] = useState({})
  const [startRecall, setStartRecall] = useState(false)
  const [returnGoal, setReturnGoal] = useState()
  const [showMap, setShowMap] = useState(false)
  const [lesson, setLesson] = useState()
  const [focus, setFocus] = useState(false)
  const [modal, setModal] = useState('')
  const [menu, setMenu] = useState('')
  const [practice, setPractice] = useState(null)
  const [sessions, setSessions] = useState([])
  const [materials, setMaterials] = useState([])
  const [setupOptions, setSetupOptions] = useState({})
  const [reference, setReference] = useState()
  const [examTarget, setExamTarget] = useState()
  const [preview, setPreview] = useState()
  const [provider, setProvider] = useState({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const beforeLeave = useRef(null)
  const mapPlaces = useRef(new Map())
  const historyPlaces = useRef(new Map())
  const trendPlaces = useRef(new Map())
  const causePlaces = useRef(new Map())
  const libraryPlaces = useRef(new Map())
  const timeout = useRef()
  const noticeVersion = useRef(0)
  const actions = useRef()
  const section = sectionFor(page)
  const pageTitle = titles[page]
  const answering = page === 'practice' && !!practice
  const placeKey = account?.user.id + '/' + spaceId
  useEffect(() => {
    document.title = 'LearnOS · ' + pageTitle
  }, [pageTitle])
  useEffect(() => {
    if (!menu) return
    const outside = (e) => {
      if (!actions.current?.contains(e.target)) setMenu('')
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  const user = account?.user
  const space = account?.spaces.find((s) => s.id === spaceId)
  const editing = native && answering && editablePractice(practice.session, practice.item)
  const scene = useMemo(() => editing ? practiceScene(practice.session, practice.item) : undefined,
    [editing, practice?.item.id])
  useLayoutEffect(() => {
    if (!native || !user) return
    if (scene) scene.save({ focus })
    // A second interruption while choosing between a local draft and a
    // remote submission must still lead back to the conflict dialog.
    else if (!practice?.recoveringDraft) clearPracticeScene()
  }, [user, scene, focus, practice?.recoveringDraft])
  const { origin, back } = usePageHistory({
    page, visit, spaceId, userId: user?.id, spaces: account?.spaces, practice, busy, lessonId: lesson?.id,
    restore: (target) => run(async () => {
      await load(target.page, target.spaceId, account, target)
      setFocus(false)
    }),
  })
  function notify(text = '') {
    const version = ++noticeVersion.current
    clearTimeout(timeout.current)
    function showToast() {
      if (version !== noticeVersion.current) return
      setNotice(text)
      if (text) timeout.current = setTimeout(() => setNotice(''), 6000)
    }
    // Send every occurrence, including repeated messages, above the native ink views.
    const handler = window.webkit?.messageHandlers?.learnOSNotice
    if (!handler) return showToast()
    setNotice('')
    handler.postMessage({ text }).catch(showToast)
  }
  async function run(fn) {
    if (lock.current) return
    setMenu('')
    lock.current = true
    setBusy(true)
    try {
      await beforeLeave.current?.()
      await fn()
      return true
    } catch (e) {
      notify(e.message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function load(next, id, info = account, target) {
    // An all-spaces study result can refer to a membership added in another tab.
    if (!info.spaces.some(s => s.id === id)) {
      const latest = await api('/me')
      if (latest.user.id !== info.user.id || !latest.spaces.some(s => s.id === id))
        throw new Error('当前账号无法访问这条空间记录。')
      info = latest
    }
    if (next === 'assistant') {
      setMaterials(await api('/spaces/' + id + '/materials'))
      setReference(null)
      setExamTarget(null)
    } else if (['dashboard', 'history', 'mistakes', 'practice'].includes(next)) {
      const list = await api('/study/' + id)
      if (target?.scene) {
        const view = await restorePracticeScene(target.scene, list, api)
        if (view) {
          setPractice(view)
          setFocus(!!target.scene.focus)
        } else next = 'dashboard'
      } else if (next === 'practice') {
        const selected = list.find(s => s.id === target?.session)
        if (target?.studyLink && (!selected || target.position != null && !selected.items[target.position]))
          throw new Error('这条练习记录已不可用')
        const item = selected?.items[target?.position]
        // Never request an unopened position during navigation. Doing so could generate a new question.
        setPractice(!selected ? null : item && item.id !== selected.currentId
          ? await api('/practice/' + selected.id + '/open', { position: target.position })
          : await api('/practice/' + selected.id))
      }
      setSessions(list)
    }
    localStorage.setItem('space/' + info.user.id, id)
    setAccount(info)
    setSpaceId(id)
    if (next !== 'practice') setPractice(null)
    setVisit(target?.visit || {})
    setStartRecall(target?.recall || false)
    setShowMap(!!target?.map)
    setReturnGoal(next === 'dashboard' && page === 'practice' && id === spaceId && user?.id === info.user.id
      ? practice?.session.diagnosticGoalId : undefined)
    setLesson(next === 'lessons' ? target?.lesson || (target?.lessonId && { id: target.lessonId }) : undefined)
    setPage(next)
  }
  async function refreshAI() {
    setProvider(await api('/ai'))
  }
  async function boot(info) {
    try {
      const initial = !info
      info ||= await api('/me')
      identify(info.user.id)
      const saved = initial && history.state?.userId === info.user.id &&
        info.spaces.some(s => s.id === history.state.spaceId) ? history.state : null
      const selected = saved?.spaceId ?? localStorage.getItem('space/' + info.user.id)
      const route = initial && Object.keys(titles).find(key => location.hash === '#' + key)
      const query = new URLSearchParams(location.search)
      const id = info.spaces.find((s) => s.id === selected)?.id || info.spaces[0].id
      const bookmark = native && initial && !location.search && readPracticeScene(info.user.id, id)
      // A new WebKit process starts at the site root. On reload, defer to
      // explicit browser history unless it identifies this exact exercise.
      const restore = bookmark && ((!saved && !location.hash) || (route === 'practice' &&
        saved?.session === bookmark.session && saved.position === bookmark.position))
      await refreshAI()
      if (restore) await load('practice', id, info, { scene: bookmark })
      else await load(route || 'dashboard', id, info, saved)
      setError('')
      if (query.has('oauth_error')) notify(query.get('oauth_error'))
      if (query.has('oauth_plan')) setModal('consent')
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    boot()
  }, [])
  function navigate(next, id = spaceId) {
    if (page === next && id === spaceId && !answering) {
      setMenu('')
      return
    }
    setFocus(false)
    run(() => load(next, id))
  }
  // “全部记录” and the overview counts link to an unfiltered list. Regular
  // tab changes and Back keep the user's search and position.
  function shortcut(next) {
    if (next === 'history' || next === 'mistakes') historyPlaces.current.delete(placeKey + '/' + next)
    navigate(next)
  }
  const configureAI = () => run(() => setModal('ai'))
  const register = () => run(() => setModal('account'))
  const setup = () => openSetup()
  const followup = (session) => openSetup({
    worksheet: true, planning: true, followupOf: session.id, subject: session.config.subject,
    request: '针对本次错题或不确定的步骤出变式。同类错因合并练习，必要时先验证疑点，再回到原考点。'
  })
  const askMaterial = (item) => run(async () => {
    await load('assistant', spaceId)
    setReference(item.id)
    setModal('')
  })
  const practiceMaterial = (m) => run(() => start({ count: 1, subject: m.subject, topic: topicsOf(m)[0] || '' }, m.id))
  const openLessons = lesson => run(async () => {
    await load('lessons', spaceId, account, { lesson })
    setModal('')
  })
  const teachMaterial = item => openLessons({
    subject: item.subject, topic: topicsOf(item)[0] || item.title, materialIds: [item.id],
  })
  const material = (id, onCardSaved) => run(async () => {
    setPreview({ item: await api('/spaces/' + spaceId + '/materials/' + id), onCardSaved })
    setModal('material')
  })
  const exam = (target, id = spaceId) => run(async () => {
    await load('assistant', id)
    setExamTarget(target)
  })
  function openStudyItem({ spaceId: id, target }) {
    if (target.kind === 'exam') return exam(target, id)
    if (target.kind === 'practice') run(() => load('practice', id, account, {
      session: target.sessionId, position: target.position, studyLink: true,
    }))
  }
  function openSetup(initial, suggestFirst = false) {
    run(async () => {
      setMaterials(await api('/spaces/' + spaceId + '/materials'))
      setSetupOptions({ initial, suggestFirst })
      setModal('setup')
    })
  }
  function openExercise(view) {
    notify('')
    setPractice(view)
    setVisit({})
    setPage('practice')
    setModal('')
  }
  const [starting, setStarting] = useState('')
  useAIOverlay(starting)
  async function start(config, materialId, taskKey) {
    if (!materialId && config.source !== 'bank') {
      setStarting(config.source === 'select' ? '正在选题' : config.worksheet ? '正在准备首题' : '正在生成题目')
    }
    try {
      if (config.source === 'generate') config = { independentReview: true, ...config }
      openExercise(await api('/study/' + spaceId, { config, materialId, taskKey }))
    } finally {
      setStarting('')
    }
  }
  const retry = (itemIds, taskKey) => api('/study/' + spaceId + '/retry', { itemIds, taskKey }).then(openExercise)
  const diagnose = (goalId, topicIds, onError, options) => run(async () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    setStarting('正在生成摸底题')
    try {
      openExercise(await api('/study/' + spaceId, { diagnostic: { goalId, topicIds, timeZone, independentReview: true, ...options } }))
    } catch (e) {
      onError(e)
    } finally {
      setStarting('')
    }
  })
  const example = () => api('/study/' + spaceId + '/example', {}).then(openExercise)
  function resume(session, position) {
    return run(async () => {
      const index = position ?? session.items.findIndex((i) => i.id === session.currentId)
      openExercise(await api('/practice/' + session.id + '/open', { position: index }))
    })
  }
  async function completeSession(session) {
    await load('dashboard', spaceId)
    setFocus(false)
    notify('已提交 ' + session.items.length + ' 题 · ' + (adaptiveEndLabel(session) || '本组练习完成'))
  }
  function focusMap(element) {
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView({ block: 'start' })
    setShowMap(false)
  }
  const mapRef = showMap ? focusMap : undefined
  const returnPage = practice?.session.diagnosticGoalId ? 'dashboard' : origin || 'dashboard'
  const report = returnPage === origin ? back : () => navigate('dashboard')
  const serverSettings = native && (
    <button className={error ? 'btn' : undefined} onClick={() => run(() => native.postMessage({ action: 'settings' }))}>
      <Server />
      更改服务器
    </button>
  )
  if (error || !space)
    return (
      <div className="boot stack">
        <img width="52" src="/mark.svg" />
        <strong>{error || '正在打开 LearnOS…'}</strong>
        {error && (
          <button className="btn" onClick={() => boot()}>
            <RefreshCw />
            重新连接
          </button>
        )}
        {error && serverSettings}
      </div>
    )
  return (
    <>
      <header className="site-header" hidden={focus} inert={busy}>
        <div className="header-wrap">
          <button className="brand" aria-label="LearnOS" title="今天" onClick={() => navigate('dashboard')}>
            <img src="/mark.svg" alt="" />
            <span>LearnOS</span>
          </button>
          <nav className="pages" aria-label="主导航">
            {pages.map(([key, Icon, label]) => (
              <button
                key={key}
                aria-current={section === key ? 'page' : undefined}
                className={section === key ? 'current' : ''}
                onClick={() => navigate(key)}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div
            ref={actions}
            className="header-actions"
            onBlur={(e) => {
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMenu('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMenu('')
            }}
          >
            <button
              className="mobile-pages"
              aria-label="切换页面"
              aria-expanded={menu === 'pages'}
              onClick={() => setMenu(menu === 'pages' ? '' : 'pages')}
            >
              {pageTitle}
              <ChevronDown size={14} />
            </button>
            {menu === 'pages' && (
              <nav className="popover mobile-pages-menu" aria-label="切换页面">
                {pages.map(([key, Icon, label]) => (
                  <button key={key} aria-current={section === key ? 'page' : undefined} onClick={() => navigate(key)}>
                    <Icon />
                    {label}
                    {key === section && <Check className="ml blue" />}
                  </button>
                ))}
              </nav>
            )}
            <button
              className="space-select"
              title={space.name}
              aria-label={'切换空间 · ' + space.name}
              aria-expanded={menu === 'space'}
              onClick={() => setMenu(menu === 'space' ? '' : 'space')}
            >
              {space.personal ? <House /> : <UsersRound />}
              <span>{space.name}</span>
              <ChevronDown size={15} />
            </button>
            <div className="sep" />
            <button
              className="iconBtn"
              aria-label="主题"
              title="主题"
              aria-expanded={menu === 'theme'}
              onClick={() => setMenu(menu === 'theme' ? '' : 'theme')}
            >
              {theme === 'black' ? <MoonStar /> : dark ? <Moon /> : <Sun />}
            </button>
            <button
              className="avatar"
              aria-label="账户菜单"
              aria-expanded={menu === 'account'}
              onClick={() => setMenu(menu === 'account' ? '' : 'account')}
            >
              {user.guest ? <UserRound size={18} /> : [...user.name][0]?.toUpperCase()}
            </button>
            {menu === 'theme' && (
              <div className="popover theme-menu">
                {[
                  [Monitor, 'system', '跟随系统'],
                  [Sun, 'light', '浅色'],
                  [Moon, 'dark', '深色'],
                  [MoonStar, 'black', '纯黑'],
                ].map(([Icon, key, label]) => (
                  <button
                    key={key}
                    onClick={() => {
                      setTheme(key)
                      setMenu('')
                    }}
                  >
                    <Icon />
                    {label}
                    {theme === key && <Check className="ml blue" />}
                  </button>
                ))}
              </div>
            )}
            {menu === 'space' && (
              <div className="popover">
                {account.spaces.map((s) => (
                  <button key={s.id} onClick={() => s.id === spaceId ? setMenu('') : navigate(page, s.id)}>
                    {s.personal ? <House /> : <UsersRound />}
                    {s.name}
                    {s.id === space.id && <Check className="ml blue" />}
                  </button>
                ))}
                <button onClick={() => run(() => setModal('space'))} aria-haspopup="dialog">
                  <Layers />
                  空间管理
                </button>
              </div>
            )}
            {menu === 'account' && (
              <div className="popover">
                <button onClick={register}>
                  <UserRound />
                  {user.guest ? '登录 / 注册' : user.name}
                </button>
                <button onClick={configureAI}>
                  <Settings />
                  AI 设置
                </button>
                {serverSettings}
                <button onClick={() => run(() => setModal('about'))} aria-haspopup="dialog">
                  <Info />
                  关于与源代码
                </button>
                {!user.guest && (
                  <button onClick={() => run(async () => boot(await api('/logout', {})))}>
                    <LogOut />
                    退出登录
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <main tabIndex={-1} className={'shell' + (focus ? ' focused' : '')}>
        {!answering && !(page === 'lessons' && lesson?.id) && <SectionNav {...{ page, navigate, busy }} />}
        {page === 'practice' &&
          (practice ? (
            <Practice
              key={practice.item.id + ':' + practice.item.revision}
              {...practice}
              scene={scene}
              {...{ provider, configureAI, setup, openSetup, resume, notify, beforeLeave, run, busy, focus, setFocus, followup, exam }}
              blocking={busy || !!modal}
              menuOpen={Boolean(menu)}
              show={setPractice}
              completeSession={completeSession}
              report={report} reportLabel={titles[returnPage]}
            />
          ) : (
            <PracticeHome {...{ sessions, resume, setup, busy }} navigate={shortcut} ready={provider.ready}
              suggest={() => openSetup(undefined, true)} example={() => run(example)} />
          ))}
        {page === 'library' && (
          <Library
            key={user.id + spaceId}
            places={libraryPlaces.current}
            ready={provider.ready}
            {...{ user, space, notify }}
            ask={askMaterial}
            teach={teachMaterial}
            practice={practiceMaterial}
          />
        )}
        {page === 'assistant' && (
          <Assistant
            key={placeKey + (reference || '')}
            {...{ space, visit, materials, setMaterials, provider, configureAI, reference, openSetup, openStudyItem, examTarget }}
            showMap={() => run(() => load('dashboard', spaceId, account, { map: true }))}
          />
        )}
        {page === 'trends' && (
          <Suspense fallback={<p className="muted">正在打开周报…</p>}>
            <StudyTrends key={user.id + spaceId} {...{ spaceId, configureAI, busy, openSetup }} ready={provider.ready}
              places={trendPlaces.current} placeKey={placeKey}
              openEvidence={target => openStudyItem({ spaceId, target })}
              adjustPlan={() => setModal('weekPlan')} />
          </Suspense>
        )}
        {page === 'lessons' && (
          <Suspense fallback={<p className="muted">正在打开课堂…</p>}>
            <Lessons key={user.id + spaceId} ready={provider.ready} target={lesson} select={setLesson}
              back={origin ? back : () => navigate('practice')} returnLabel={titles[origin] || '智能练习'}
              {...{ spaceId, visit, openSetup, configureAI, material, notify }} />
          </Suspense>
        )}
        {page === 'cards' && (
          <Suspense fallback={<p className="muted">正在打开记忆卡片…</p>}>
            <MemoryCards key={user.id + spaceId} ready={provider.ready}
              {...{ spaceId, visit, navigate, openSetup, startRecall, configureAI, notify }} />
          </Suspense>
        )}
        {page === 'causes' && (
          <Suspense fallback={<p className="muted">正在整理错题…</p>}>
            <MistakeCauses key={user.id + spaceId} {...{ spaceId, busy, openSetup, navigate }}
              places={causePlaces.current} placeKey={placeKey}
              openEvidence={target => openStudyItem({ spaceId, target })}
              retry={itemIds => run(() => retry(itemIds))} />
          </Suspense>
        )}
        {['history', 'mistakes'].includes(page) && (
          <Review {...{ page, sessions, resume, busy, navigate, setup }}
            places={historyPlaces.current} placeKey={placeKey + '/' + page}
            retry={itemIds => run(() => retry(itemIds))} />
        )}
        {page === 'dashboard' && (
          <Report
            key={user.id + spaceId + page}
            places={mapPlaces.current}
            mapRef={mapRef}
            placeKey={placeKey}
            navigate={shortcut}
            {...{ sessions, resume, setup, space, material, exam, openSetup, openLessons, busy, configureAI }}
            {...{ diagnose, returnGoal }}
            recall={ids => run(() => load('cards', spaceId, account, { recall: ids ?? true }))}
            ready={provider.ready}
            retry={(itemIds, taskKey) => run(() => retry(itemIds, taskKey))}
            practice={(config, materialId, taskKey, onError) => run(() => start(config, materialId, taskKey).catch(onError))}
            example={() => run(example)}
          />
        )}
      </main>
      {modal === 'about' && (
        <Modal title="关于 LearnOS" onClose={() => setModal('')}>
          <div className="stack">
            <p>© 2026 Lu Yifei 及贡献者。LearnOS 核心软件采用 GNU AGPL 第 3 版许可，允许按许可条款修改和再分发，不提供任何担保。</p>
            {__LEARNOS_SOURCE_URL__
              ? <a href={__LEARNOS_SOURCE_URL__} target="_blank" rel="noreferrer">获取当前版本源代码</a>
              : <p className="muted">此站点尚未配置源码下载地址。可向站点维护者索取当前版本源码。</p>}
            <div className="row wrap">
              <a href="/LICENSE.txt" target="_blank" rel="noreferrer">AGPL-3.0 全文</a>
              <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer">第三方许可</a>
              <a href="/PRIVACY.txt" target="_blank" rel="noreferrer">数据与隐私</a>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'space' && (
        <SpaceManagement {...{ user, space, notify, register }} personalId={account.spaces.find(s => s.personal).id}
          refresh={async id => load(page, id, await api('/me'))} onClose={() => setModal('')} />
      )}
      {modal === 'weekPlan' && <WeekPlan spaceId={spaceId} onClose={() => setModal('')} />}
      {modal === 'material' && (
        <Preview {...preview} ready={provider.ready} onClose={() => setModal('')} ask={askMaterial}
          practice={practiceMaterial} teach={page === 'lessons' ? undefined : teachMaterial} />
      )}
      {['setup', 'setupAI'].includes(modal) && (
        <Setup
          materials={materials}
          initial={
            setupOptions.initial ||
            (page === 'practice' && !practice?.session.config.worksheet && !practice?.session.config.retry
              ? { ...practice?.session.config, source: 'generate', materialIds: [], attachments: [], catalog: undefined, catalogTopics: undefined }
              : undefined)
          }
          suggestFirst={setupOptions.suggestFirst}
          {...{ spaceId, provider, start, retry, example }}
          configureAI={() => setModal('setupAI')}
          onClose={() => setModal('')}
        />
      )}
      {['ai', 'setupAI'].includes(modal) && (
        <Modal
          title="AI 设置"
          onClose={() => {
            setModal(modal === 'setupAI' ? 'setup' : '')
            refreshAI().catch((e) => notify(e.message))
          }}
        >
          <AISettings initial={provider} user={user} onChange={setProvider} />
        </Modal>
      )}
      {modal === 'account' && (
        <Account
          user={user}
          onClose={() => setModal('')}
          onDone={(info) => {
            setModal('')
            boot(info)
          }}
        />
      )}
      {modal === 'consent' && (
        <Modal title="已启用 ChatGPT 套餐" onClose={() => setModal('')}>
          <p>出题、批改和提问将使用你的 ChatGPT 额度，用量可在 ChatGPT 设置中管理。</p>
          <button className="btn primary" onClick={() => setModal('')}>
            知道了
          </button>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button aria-label="关闭通知" onClick={() => notify('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}

function Account({ user, onClose, onDone }) {
  const canSetPassword = user.username?.startsWith('@')
  const [action, setAction] = useState(user.guest ? 'register' : 'password')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      onDone(await api('/' + action, Object.fromEntries(new FormData(e.currentTarget))))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Modal title={user.guest ? 'LearnOS 账户' : '我的账户'} onClose={onClose}>
      <div className="stack">
        {user.guest ? (
          <div className="segment">
            {['register', 'login'].map((a, i) => (
              <button
                key={a}
                className={a === action ? 'current' : ''}
                onClick={() => {
                  setAction(a)
                  setError('')
                }}
              >
                {['注册账户', '登录账户'][i]}
              </button>
            ))}
          </div>
        ) : (
          <div>
            <strong>{user.name}</strong>
            <p className="muted wrap">
              登录名 <span className="account-username">{user.username}</span>
            </p>
          </div>
        )}
        {(user.guest || canSetPassword) && (
          <form className="stack" onSubmit={submit}>
            <label className="field">
              用户名
              <input required minLength={2} maxLength={40} autoComplete="username" name="username" />
            </label>
            <label className="field">
              密码
              <input
                required
                placeholder="至少 8 个字符"
                type="password"
                minLength={8}
                autoComplete={action === 'login' ? 'current-password' : 'new-password'}
                name="password"
              />
            </label>
            {user.guest && (
              <small className="muted">注册可保存访客进度。登录已有账户会切换到该账户的学习记录。</small>
            )}
            {error && <span className="error">{error}</span>}
            <button className="btn primary" disabled={busy}>
              {busy
                ? '请稍候…'
                : { login: '登录', register: '注册并保留进度', password: '设置用户名和密码' }[action]}
            </button>
          </form>
        )}
        {user.guest && <ChatGPTSignIn user={user} />}
      </div>
    </Modal>
  )
}

// A learner starting straight from a suggestion doesn't need the manual
// worksheet planner, and the manual flow doesn't need recommendations.
const PracticeSuggestions = lazy(() => import('./PracticeSuggestions'))
const PlanningOptions = lazy(() => import('./Planning').then(m => ({ default: m.PlanningOptions })))
const PlanPreview = lazy(() => import('./Planning').then(m => ({ default: m.PlanPreview })))
const defaults = { subject: '', topic: '', level: '', kind: '', request: '', count: 10, target: 0, source: 'generate', independentReview: true }

function Setup({ spaceId, materials, initial, provider, start, retry, example, onClose, configureAI, suggestFirst }) {
  const [config, setConfig] = useState(() => ({
    ...defaults, ...initial, count: initial?.planning ? defaults.count : initial?.count ?? defaults.count,
  }))
  const [planCount, setPlanCount] = useState(initial?.planning ? initial.count ?? null : null)
  // Load on first use, then retain the choices while editing the form.
  const [suggesting, setSuggesting] = useState(suggestFirst || null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [proposal, setProposal] = useState(null)
  const initialSubject = useRef('')
  // Typing the first subject may take several keystrokes after free-form topics.
  const change = (patch, keepTopics = false) => setConfig(s => {
    const switched = patch.subject !== undefined && s.subject.trim() && s.subject.trim() !== patch.subject.trim()
    return { ...s, ...(switched && !keepTopics && { topics: undefined, topic: '' }), ...patch }
  })
  const files = useAttachments(initial?.attachments, busy)
  const refs = useMaterialRefs(materials, initial?.materialIds)
  const generate = config.source === 'generate'
  const worksheet = generate && !!config.worksheet
  const planning = worksheet && config.planning
  useAIOverlay(busy && !suggesting && planning && !proposal && '正在规划试卷')
  const activity = config.source === 'select' ? '正在选题'
    : planning ? '正在规划' : worksheet ? '正在准备首题' : '正在出题'
  const selection = useMemo(() => topicSelection(materials, config.subject), [materials, config.subject])
  const committed = selection.unique(config.topics || [])
  const selected = selection.unique([...committed, config.topic])
  const multi = selected.length > 1
  const combined = generate && multi && config.mix === 'combined'
  const smart = generate && multi && config.mix === 'smart'
  const [smartCount, setSmartCount] = useState(initial?.mix === 'smart' ? initial.count ?? null : null)
  const combinedKind = (config.combinedKind ?? (Object.hasOwn(combinedModes, config.kind) ? config.kind : '')) || (smart ? '' : '单选题')
  const adaptive = generate && !worksheet && !!config.adaptive && !multi
  const scope = {
    ...config, worksheet, adaptive, planning,
    topic: multi ? '' : selected[0] || '',
    topics: multi ? selected : undefined,
    mix: multi && (generate || !['smart', 'combined'].includes(config.mix)) ? config.mix : undefined,
    kind: combined || smart ? combinedKind : config.kind,
    topicOrder: undefined,
    topicGroups: undefined,
    examRef: planning ? config.examRef : undefined,
    examSources: planning ? config.examSources : undefined,
    examMode: planning ? config.examMode : undefined,
    examExpand: planning ? config.examExpand : undefined,
    followupOf: planning ? config.followupOf : undefined,
    attachments: config.source !== 'bank' ? files.attachments : [],
    materialIds: config.source !== 'bank' ? refs.ids : [],
  }
  const [batch, setBatch] = useState(0)
  const batches = catalogBatches(config)
  const range = batches[batch]
  const chooseCatalog = !adaptive && canUseTopicCatalog(scope)
  const automatic = usesTopicCatalog({ ...scope, catalog: undefined }, materials)
  const catalog = chooseCatalog ? (config.catalog ?? automatic) : undefined
  const [limit, setLimit] = useState(initial?.adaptive ? initial.count ?? defaultLimit : defaultLimit)
  const count = combined ? 1 : smart ? smartCount : planning ? planCount : adaptive ? limit : config.count
  const layout = worksheet && !planning && !smart && !combined && layoutSummary(count, scope.kind, config.level)
  const needsAI = config.source !== 'bank' && !provider.ready
  const warmCatalog =
    config.source !== 'bank' && provider.ready && provider.provider === 'chatgpt' &&
    (!provider.planModel || !!provider.planEffort || Object.keys(provider.planTaskModels ?? {}).length > 0 ||
      Object.keys(provider.planTaskOptions ?? {}).length > 0)
  useEffect(() => {
    // Overlap model discovery with filling out the form. This never generates a question.
    if (warmCatalog) api('/ai/models?warm=1').catch(() => {})
  }, [warmCatalog])
  const pool = generate ? materials : materials.filter((m) => m.question)
  const subjects = pool.filter((m) => !config.subject || m.subject === config.subject)
  // Free-form secondary tags still find bank questions, but suggesting them
  // as the main topic of a new question would create an unrelated map node.
  const primaryTopics = useMemo(() => {
    const skills = materials.map(skillOf)
    const { names, resolve } = aliasResolver(skills)
    const subject = config.subject.trim().normalize('NFKC')
    return skills.flatMap(s => {
      if (!s.topic || (subject && s.subject.normalize('NFKC') !== subject)) return []
      const topic = resolve(s.subject, s.topic)
      return [topic, ...(names.get(topicKey(s.subject, topic)) || [])]
    })
  }, [materials, config.subject])
  const primaryOnly = config.source === 'bank' && config.primaryOnly
  const topicNames = useMemo(() => practiceTopics(materials, primaryOnly), [materials, primaryOnly])
  const bankTopics = useMemo(() => {
    if (generate) return
    const available = new Set()
    for (const m of materials) {
      if (m.question) for (const name of topicNames(m)) available.add(topicKey(m.subject || '', name))
    }
    return node => [node.topic, ...node.aliases].find(name => available.has(topicKey(node.subject, name)))
  }, [generate, materials, topicNames])
  const topicItems = generate ? primaryTopics : subjects.flatMap(topicNames)
  const topics = subjects.filter(bankScope(materials, scope, topicNames, selection).matches)
  const knownTopics = useMemo(() => new Set(primaryTopics.map(t => t.normalize('NFKC'))), [primaryTopics])
  function pickTopics(subject, names, draft = '') {
    if (!subject.trim() && names.length) {
      const matches = new Set(pool.filter(m => topicNames(m).includes(names[0])).map(m => m.subject))
      if (matches.size === 1) subject = [...matches][0]
    }
    change({ subject, topics: names, topic: draft, adaptive: false, ...(!generate && { kind: '' }) })
    setError('')
  }
  const available = topics.filter(
    (m) =>
      m.question &&
      (!config.kind || config.kind === m.question.kind) &&
      (!config.level || config.level === m.question.level)
  ).length
  function switchSource(source) {
    setError('')
    change({ source, primaryOnly: false })
  }
  function list(field, title, values, reset = {}) {
    const free = generate && field !== 'level'
    const props = {
      value: config[field],
      onChange: (e) => change({ [field]: e.target.value, ...reset }),
    }
    return (
      <label className="field" onFocusCapture={field === 'subject' ? () => { initialSubject.current = config.subject.trim() } : undefined}>
        {title}
        {free ? (
          <SuggestInput items={values} value={config[field]} aria-label={title}
            onValueChange={value => change({ [field]: value }, field === 'subject' && !initialSubject.current)}
            required={adaptive && field === 'topic'}
            placeholder={adaptive && field === 'topic' ? '填写一个主线知识点' :
              field === 'kind' ? '多题型用顿号分隔，如单选题、填空题' : '自由输入'} />
        ) : (
          <select {...props}>
            <option value="">不限</option>
            {[...new Set([...values, config[field]].filter(Boolean))].map(v => (
              <option value={v} key={v}>{v}</option>
            ))}
          </select>
        )}
      </label>
    )
  }
  async function prepare(action) {
    if (busy || files.uploading) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function submit(e) {
    e.preventDefault()
    if (needsAI || (!generate && !available)) return
    if (multi && !config.subject.trim()) return setError('多选知识点时，请填写一个学科。')
    prepare(async () => {
      const options = {
        ...scope,
        catalogTopics: range,
        catalog,
        prefetch: !worksheet && !combined && config.prefetch,
        localGrading: !adaptive && config.localGrading,
        count: generate ? count : Math.min(count, available),
      }
      if (planning && !proposal) {
        setProposal(await api('/planning/' + spaceId, options))
      } else {
        await start(proposal?.config || options)
      }
    })
  }
  function customize(options) {
    // A suggestion starts a fresh practice, independent of any previous
    // worksheet, files, material references or adaptive settings.
    setConfig({ ...defaults, ...options })
    setPlanCount(null)
    setSmartCount(null)
    setLimit(defaultLimit)
    files.setAttachments([])
    refs.setIds([])
    setError('')
    setSuggesting(false)
  }
  function begin(choice) {
    prepare(() => {
      if (choice.example) return example()
      if (choice.retryId) return retry([choice.retryId])
      return start(choice.config)
    })
  }
  const form = proposal ? (
    <PlanPreview {...{ proposal, setProposal, submit, busy, error, materials }}
      back={() => { setProposal(null); setError('') }} />
  ) : (
    <form className="stack setup-form" onSubmit={submit} inert={busy}>
      {range ? <div className="stack">
        <div className="row wrap">
          <strong>{config.subject} · {config.rangeTitle || '目录练习'}</strong>
          <button className="link ml" type="button"
            onClick={() => change({ catalogTopics: undefined, rangeTitle: undefined, catalog: undefined,
              topics: range, topic: '', adaptive: false })}>调整知识点</button>
          <button className="link" type="button"
            onClick={() => change({ catalogTopics: undefined, rangeTitle: undefined, catalog: undefined })}>解除范围</button>
        </div>
        {batches.length > 1 && <label className="field">目录较大，分组练习
          <select value={batch} onChange={e => setBatch(Number(e.target.value))}>
            {batches.map((list, i) => <option key={i} value={i}>第 {i + 1} 组 · {list[0]} 至 {list.at(-1)}</option>)}
          </select>
        </label>}
        <details>
          <summary>限选 {range.length} 个知识点 · 跳过未学</summary>
          <p className="muted">{range.join('、')}</p>
        </details>
      </div> : <div className="segment" role="group" aria-label="题目来源">
        {Object.entries(sourceLabels).map(([key, name]) => (
          <button
            key={key}
            type="button"
            disabled={busy}
            aria-pressed={key === config.source}
            className={key === config.source ? 'current' : ''}
            onClick={() => switchSource(key)}
          >
            {key === 'generate' ? <Sparkles /> : key === 'select' ? <ListChecks /> : <BookOpen />}
            {name}
          </button>
        ))}
      </div>}
      {generate ? <PlanningOptions {...{ config, spaceId }} attachments={files.attachments}
        change={patch => { change(patch); setError('') }} /> : (
        <small className="muted source-help" role="status">
          {!available
            ? '当前题库暂无匹配题目，可调整条件或改用 AI 出题。'
            : config.source === 'select'
              ? 'AI 从当前题库的 ' + available + ' 道匹配题中选题。'
              : '当前题库有 ' + available + ' 道符合条件的题目。'}
        </small>
      )}
      <div className="pair">
        {!range && <div className="practice-scope">
          {list('subject', '学科', pool.map(m => m.subject), { kind: '' })}
          {adaptive ? <div>
            {list('topic', '主线知识点（必填）', primaryTopics)}
            <TopicPicker spaceId={spaceId} subject={config.subject} value={config.topic}
              onPick={(subject, topic) => change({ subject, topic })} />
          </div> : <TopicInput id="practice-topic" spaceId={spaceId} subject={config.subject} selected={selected}
            draft={config.topic} committed={committed} items={topicItems} getValue={bankTopics}
            pick={pickTopics} edit={topic => change({ topic, ...(!generate && { kind: '' }) })} />}
          {multi && <MixOptions {...{ generate, change, selected }} mix={scope.mix}
            count={generate ? count : Math.min(count, available)} />}
        </div>}
        {combined || smart ? <CombinedKind automatic={smart} kind={combinedKind} change={combinedKind => change({ combinedKind })} /> : list(
          'kind',
          '题型',
          topics.map((m) => m.question?.kind)
        )}
        {list('level', '难度', ['基础', '中等', '进阶', ...topics.map((m) => m.question?.level)])}
        <div className="field">
          <div className="count-label">
            <label htmlFor="question-count">{adaptive ? '题量上限' : smart || (planning && !combined) ? '题量（可留空）' : '题量'}</label>
            {generate && !worksheet && !range && !multi && (
              <label>
                <input
                  type="checkbox"
                  aria-label="自动题量"
                  checked={adaptive}
                  onChange={(e) => change({ adaptive: e.target.checked, topics: undefined, topic: scope.topic })}
                />
                自动
              </label>
            )}
          </div>
          <input
            id="question-count"
            type="number"
            readOnly={combined}
            required={!planning && !smart}
            placeholder={planning || smart ? '自动' : undefined}
            inputMode="numeric"
            min={adaptive ? mainGoal : 1}
            max={worksheet ? maxWorksheetCount : 100}
            value={count ?? ''}
            onChange={e => {
              const value = e.target.value === '' ? null : e.target.valueAsNumber
              if (smart) setSmartCount(value)
              else if (planning) setPlanCount(value)
              else if (adaptive) setLimit(value)
              else change({ count: value })
            }}
          />
        </div>
        <label className="field">
          每题目标（秒）
          <input
            type="number"
            placeholder="不限时"
            min="0"
            max="86400"
            value={config.target || ''}
            onChange={(e) => change({ target: +e.target.value })}
          />
        </label>
      </div>
      {adaptive && (
        <small className="source-help muted" role="status">
          主线连续独立答对 {mainGoal} 题达标。疑似薄弱点补练连对 {repairGoal} 题或练满 {repairLimit} 题后回主线验证。补练计入上限。
        </small>
      )}
      {chooseCatalog && !range && (
        <div className="setup-scope">
          <label htmlFor="topic-scope">考点范围</label>
          <select id="topic-scope" value={config.catalog ?? 'auto'}
            onChange={e => change({ catalog: e.target.value === 'auto' ? undefined : e.target.value === 'true' })}>
            <option value="auto">自动 · {automatic ? '仅限知识库' : '允许库外'}</option>
            <option value="true">仅限知识库</option>
            <option value="false">自由出题</option>
          </select>
          <small className="muted" role="status">
            {catalog ? '跳过标为未学的考点' : config.catalog === false ? '允许知识库外的考点' :
              config.request.trim() ? '按练习要求自由选考点' : '没有匹配的知识库考点'}
          </small>
        </div>
      )}
      {generate && !planning && selected.some(name => !knownTopics.has(name.normalize('NFKC'))) && (
          <small className="source-help muted" role="status">
            未匹配到知识库的主考点会在学习地图中标为「库外」。
          </small>
        )}
      {config.source !== 'bank' && (
        <div className="field">
          <label htmlFor="requirements">练习要求</label>
          <div
            className="composer requirements"
            onPaste={range ? undefined : files.onPaste}
            onDrop={range ? undefined : files.onDrop}
            onDragOver={(e) => e.preventDefault()}
          >
            <textarea
              id="requirements"
              value={config.request}
              maxLength={4000}
              rows="2"
              placeholder={range ? '可补充题型、难度或复习重点' : planning ? '如综合几次考试中反复出错的考点，再从答对的题里选两道出提高题' : '输入练习要求。参考考卷和多考点组卷可选「深入规划」。'}
              onChange={(e) => change({ request: e.target.value })}
            />
            {files.previews}
            {refs.tags}
            {!range && <div className="row">
              {files.picker}
              {refs.picker}
            </div>}
          </div>
        </div>
      )}
      {provider.ready && (
        <div className="row spread wrap">
          <label className="row">
            <input
              type="checkbox"
              checked={adaptive || !config.localGrading}
              disabled={adaptive}
              onChange={(e) => change({ localGrading: !e.target.checked })}
            />
            {adaptive ? '自动题量使用 AI 综合批改' : '提交时使用 AI 综合批改'}
          </label>
          <button type="button" className="link" disabled={busy} onClick={configureAI}>
            AI 设置
          </button>
        </div>
      )}
      {generate && (
        <div>
          <label className="row">
            <input type="checkbox" checked={config.independentReview !== false}
              onChange={e => change({ independentReview: e.target.checked })} />
            出题后独立审题
          </label>
          <small className="muted">复核模型先独立作答，非选择题再比对解答。会增加等待时间和 AI 用量。</small>
          {layout && <p className="muted">建议安排为{layout}。优先遵守练习要求。</p>}
        </div>
      )}
      {generate && !worksheet && (adaptive || count > 1) && (
        <label className="row" title="作答时预备一题。确认掌握后使用，需巩固时按实际表现重新出题。">
          <input
            type="checkbox"
            checked={!!config.prefetch}
            onChange={(e) => change({ prefetch: e.target.checked })}
          />
          提前准备下一题
          <small className="muted">可能多用额度</small>
        </label>
      )}
      {error && <span className="error">{error}</span>}
      <footer className="setup-foot">
        {worksheet && !combined && <small className="muted">{planning
          ? '题量留空时按考点和错因自动安排，最多 ' + maxWorksheetCount + ' 题。按需检索当前空间，支持时提高思考等级。先核对方案，再组卷。'
          : '首题就绪即可作答，其余题目后台生成。交卷后统一批改。'}</small>}
        {!generate && !available ? (
          <button key="switch" type="button" className="btn primary" onClick={() => switchSource('generate')}>
            改用 AI 出题
            <ArrowRight />
          </button>
        ) : needsAI ? (
          <button type="button" className="btn primary" onClick={configureAI}>
            连接 AI
            <ArrowRight />
          </button>
        ) : (
          <button className="btn primary" disabled={busy || files.uploading || (combined && selected.length > combinedLimit)}>
            {busy ? (
              config.source === 'bank' ? '准备题目中…' : <AIActivity>{activity}</AIActivity>
            ) : <>
              {planning ? '生成方案' : smart && count == null ? '智能分组并出题' : count == null ? '请填写题量' : worksheet ? '生成整份 · ' + count + ' 题'
                : adaptive ? '开始练习 · 最多 ' + limit + ' 题'
                : '开始练习 · ' + (generate ? count : Math.min(count, available)) + ' 题'}
              <ArrowRight />
            </>}
          </button>
        )}
      </footer>
    </form>
  )
  const title = suggesting ? '练习建议' : proposal ? '核对出题方案' : planning && config.followupOf ? '补偿练习' : '新建练习'
  const toggle = !proposal && (
    <button className="link ml" type="button" disabled={busy || files.uploading}
      onClick={() => { setError(''); setSuggesting(!suggesting) }}>
      {suggesting ? '手动设置' : <><Sparkles />练习建议</>}
    </button>
  )
  const content = (
    <Suspense fallback={<span className="muted" role="status">正在打开{title}…</span>}>
      {suggesting !== null && (
        <PracticeSuggestions visible={suggesting} ready={provider.ready}
          {...{ spaceId, materials, configureAI, begin, customize, busy, error, setError }} />
      )}
      {!suggesting && form}
    </Suspense>
  )
  return (
    <Modal title={title} action={toggle} onClose={() => !busy && onClose()}>
      {content}
    </Modal>
  )
}

createRoot(document.getElementById('root')).render(<AIOverlayProvider><App /></AIOverlayProvider>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const entry = new URL(import.meta.url).pathname.split('/').at(-1)
  navigator.serviceWorker.register('/sw.js?build=' + encodeURIComponent(entry)).catch(console.warn)
}
