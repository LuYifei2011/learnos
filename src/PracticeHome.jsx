import { ChevronRight, Plus, Sparkles } from 'lucide-react'
import { SessionList } from './History'
import { ContinuePractice, ExamplePreview } from './Report'
import { sessionProgress } from './ui'
import './practiceHome.css'

export function PracticeHome({ sessions, resume, setup, suggest, navigate, example, busy, ready }) {
  const active = sessions.find(session => !sessionProgress(session).complete)
  const recent = sessions.filter(session => session !== active).slice(0, 5)
  return (
    <div className="report practice-home" inert={busy}>
      <div className="row spread practice-home-heading">
        <h1>智能练习</h1>
        <div className="row wrap">
          <button className="link" onClick={suggest}><Sparkles />练习建议</button>
          <button className={active || !sessions.length ? 'btn' : 'btn primary'} onClick={setup}>
            <Plus />新建练习
          </button>
        </div>
      </div>
      {!sessions.length && (
        <>
          <p className="report-intro">
            {ready ? '新建练习时可以让 AI 出题、从知识库选题，或直接练习题库中的原题。'
              : '可以直接试做例题，或在「新建练习」中选择「题库练习」，无需连接 AI。'}
          </p>
          <ExamplePreview example={example} />
        </>
      )}
      {active && <ContinuePractice session={active} resume={resume} />}
      {!!sessions.length && (
        <div>
          <div className="report-recent row spread">
            {!!recent.length && <h2>最近练习</h2>}
            <button className="link ml" onClick={() => navigate('history')}>全部记录<ChevronRight /></button>
          </div>
          {!!recent.length && <SessionList sessions={recent} resume={resume} />}
        </div>
      )}
    </div>
  )
}
