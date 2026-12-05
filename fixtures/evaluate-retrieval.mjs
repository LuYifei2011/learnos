// Run separately from npm test. All inputs are synthetic. No LearnOS accounts or DB are used.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { answerAssistant } from '../server/assistant.js'
import { structured } from '../server/tutor.js'
import { paired, validation } from './retrieval-cases.js'

if (!process.argv.includes('--live')) {
  console.log(
    '运行 node fixtures/evaluate-retrieval.mjs --live 会使用已登录 Codex CLI 的额度，最多调用模型 21 次。'
  )
  process.exit(0)
}

function complete({ system, prompt }) {
  const cwd = mkdtempSync(join(tmpdir(), 'learnos-eval-'))
  try {
    const out = join(cwd, 'reply')
    const result = spawnSync(
      'codex',
      [
        'exec',
        '--ignore-user-config',
        '--ephemeral',
        '--skip-git-repo-check',
        '-s',
        'read-only',
        '-c',
        'model_reasoning_effort="low"',
        '-o',
        out,
        '-',
      ],
      {
        cwd,
        timeout: 100000,
        encoding: 'utf8',
        input:
          '只根据以下任务和给定的数据返回一个 JSON 对象。禁止调用工具或访问文件、网络。\n' +
          system +
          '\n' +
          prompt,
      }
    )
    if (result.error || result.status !== 0) throw Error('Codex CLI 调用失败，请检查安装和登录状态。')
    return { model: result.stderr.match(/^model: (.+)$/m)?.[1], reply: readFileSync(out, 'utf8') }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

// Alternate order. Expected sources are printed only after the calls for manual evaluation.
for (const { materials, cases } of [paired, validation]) {
  for (const [index, { id, message, history = [], expected }] of cases.entries()) {
    for (const expand of index % 2 ? [true, false] : [false, true]) {
      const calls = []
      const ai = {
        ask(_, input) {
          const start = performance.now()
          const { model, reply } = complete(input)
          calls.push({ model, ms: Math.round(performance.now() - start) })
          return reply
        },
      }
      const { response, sources, retrieval } = await answerAssistant({
        message,
        bank: materials,
        required: [],
        search: true,
        expand,
        refresh: () => materials,
        respond: (task, sources, queries) =>
          structured(ai, 'test', task, {
            message,
            history,
            scope: 'none',
            learning: null,
            required: [],
            sources,
            files: [],
            urls: [],
            queries,
          }),
      })
      console.log(
        JSON.stringify({
          id,
          message,
          expand,
          calls,
          expected,
          candidates: sources.map((s) => s.id),
          queries: retrieval.queries,
          response,
        })
      )
    }
  }
}
