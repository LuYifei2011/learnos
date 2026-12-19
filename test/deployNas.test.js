import assert from 'node:assert/strict'
import commands, { spawnSync } from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import test from 'node:test'
import timers from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/deploy-nas.mjs', import.meta.url))
const revision = 'a'.repeat(40)
const old = 'b'.repeat(40)
const stopped = 'c'.repeat(40)
const live = 'd'.repeat(40)
const images = [revision, old, stopped]
const tag = hash => 'local/learnos:git-' + hash
const labels = hash => ({ 'org.opencontainers.image.revision': hash })
const id = hash => 'sha256:' + hash[0].repeat(64)

// Preload this file only in the isolated CLI child. No host credentials, executables or network.
if (process.argv[1] === script) {
  const { scenario } = process.env
  const cleanupOnly = process.argv[2] === '--cleanup-only'
  let active = cleanupOnly ? live : scenario === 'current' ? revision : old
  const inventory = () => new Set(cleanupOnly ? [...images, live] : images)
  const nasImages = inventory()
  const macImages = inventory()
  const events = []
  process.once('exit', () => console.log(JSON.stringify(events)))
  timers.setTimeout = async () => {}
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  let secret = scenario.startsWith('missing') ? null : 'existing'
  commands.execFileSync = (bin, args, options) => {
    if (bin === '/usr/bin/security') {
      if (args[0] === 'find-generic-password') {
        if (!secret) throw Object.assign(new Error(), { status: 44 })
        return secret
      }
      events.push('save')
      secret = Buffer.from(options.input.trim().split(' ').at(-1), 'hex').toString()
      return ''
    }
    if (bin === 'op') {
      events.push('op')
      return 'fresh'
    }
    if (bin === 'git') {
      if (args[0] === 'rev-parse') return revision
      if (cleanupOnly) assert.equal(args.at(-1), live)
      return [old, stopped].join('\n')
    }
    if (args[0] === '--context') args = args.slice(2)
    const command = args.slice(0, 2).join(' ')
    if (bin === 'docker') {
      if (command === 'context show') return 'desktop-linux'
      if (command === 'context inspect') return scenario === 'remote' ? 'ssh://remote' : 'unix:///docker.sock'
      if (args[0] === 'info') return 'Docker Desktop'
      if (command === 'container ls') return args.includes('-aq') ? 'idle' : ''
      if (command === 'container inspect') return id(stopped) + ' ' + tag(stopped)
      if (command === 'image ls') return [...macImages].map(tag).join('\n')
      if (command === 'image inspect') return args.filter(a => a.startsWith('local/learnos:')).map(name => {
        const hash = name.slice(-40)
        return id(hash) + ' ' + hash
      }).join('\n')
      if (command === 'image rm') {
        events.push('Mac ' + args.join(' '))
        macImages.delete(args.at(-1).slice(-40))
        return ''
      }
    }
    throw Error('Unexpected command ' + bin + ' ' + args.join(' '))
  }
  syncBuiltinESMExports()
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const { pathname, searchParams } = new URL(url)
    if (method === 'PUT') {
      events.push('update')
      if (scenario === 'update-error') return new Response(null, { status: 500 })
      if (JSON.parse(body).StackFileContent.includes(tag(revision))) active = revision
      return Response.json({})
    }
    if (method === 'DELETE') {
      const name = decodeURIComponent(pathname.split('/images/')[1])
      events.push(['NAS', name, searchParams.get('force'), searchParams.get('noprune')].join(' '))
      if (scenario === 'nas-error') return new Response(null, { status: 500 })
      if (scenario !== 'still-present') nasImages.delete(name.slice(-40))
      return Response.json([{ Untagged: name }])
    }
    if (pathname === '/api/stacks' && scenario === 'missing-invalid') return new Response(null, { status: 401 })
    if (pathname === '/api/stacks') return Response.json([{ Name: 'learnos', Type: 2, Id: 1, EndpointId: 2 }])
    if (pathname === '/api/stacks/1') return Response.json({ Env: [] })
    if (pathname.endsWith('/file')) return Response.json({
      StackFileContent: '    image: ' + (scenario === 'untagged' ? 'local/learnos:latest' : tag(active)),
    })
    if (pathname.endsWith('/images/json')) return Response.json([...nasImages].map(hash => ({
      Id: id(hash), RepoTags: [tag(hash)], Labels: labels(hash),
    })))
    if (pathname.endsWith('/containers/json')) {
      const items = [{ Id: 'app', Image: tag(active), ImageID: id(active) }]
      if (searchParams.get('all') === 'true' && !searchParams.has('filters'))
        items.push({ Id: 'idle', Image: tag(stopped), ImageID: id(stopped) })
      return Response.json(items)
    }
    if (pathname.endsWith('/containers/app/json')) return Response.json({
      State: { Running: true, Health: { Status: scenario === 'unhealthy' ? 'unhealthy' : 'healthy' } },
      Config: { Labels: labels(scenario === 'wrong-label' ? old : active) },
    })
    if (pathname === '/') {
      if (!events.includes('homepage')) events.push('homepage')
      if (scenario === 'stack-changed') active = old
      return new Response(scenario === 'wrong-site' ? 'offline' : '<title>LearnOS</title>')
    }
    throw Error('Unexpected request ' + url)
  }
} else {
  function run(scenario, status = 0, mode) {
    const args = ['--import', import.meta.url, script]
    if (mode) args.push(mode)
    if (scenario === 'check') args.push('--check')
    const result = spawnSync(process.execPath, args, {
      encoding: 'utf8', timeout: 5000,
      env: { PATH: '', scenario, PORTAINER_TOKEN_REF: 'op://test', PORTAINER_URL: 'https://mock.invalid',
        LEARNOS_NAS_URL: 'https://learnos.invalid' },
    })
    assert.equal(result.status, status, result.stderr || result.error?.message)
    const events = JSON.parse(result.stdout.trim().split('\n').at(-1))
    if (!status && ['nas-error', 'stack-changed', 'remote'].includes(scenario)) assert.match(result.stderr, /清理/)
    else if (!status) assert.equal(result.stderr, '')
    return events
  }

  test('cache misses and explicit rotation save only validated tokens without deploying', () => {
    assert.deepEqual(run('missing', 0, '--check'), ['op', 'save', 'homepage'])
    assert.deepEqual(run('missing-invalid', 1, '--check'), ['op'])
    assert.deepEqual(run('rotate', 0, '--authorize'), ['op', 'save'])
  })

  test('read-only checks and failed deployments never remove images', () => {
    assert.deepEqual(run('check'), ['homepage'])
    assert.deepEqual(run('update-error', 1), ['update'])
    assert.deepEqual(run('unhealthy', 1), ['update'])
    assert.deepEqual(run('wrong-label', 1), ['update'])
    assert.deepEqual(run('wrong-site', 1), ['update', 'homepage'])
    assert.deepEqual(run('stack-changed'), ['update', 'homepage'])
  })

  const nas = 'NAS ' + tag(old) + ' false true'
  const mac = 'Mac image rm --no-prune ' + tag(old)
  test('standalone cleanup follows the live release even when HEAD is newer, without redeploying', () => {
    assert.deepEqual(run('cleanup', 0, '--cleanup-only'), ['homepage', nas, mac])
    for (const scenario of ['untagged', 'unhealthy', 'wrong-label']) {
      assert.deepEqual(run(scenario, 1, '--cleanup-only'), [])
    }
    for (const scenario of ['wrong-site', 'stack-changed']) {
      assert.deepEqual(run(scenario, 1, '--cleanup-only'), ['homepage'])
    }
    for (const scenario of ['nas-error', 'still-present']) {
      assert.deepEqual(run(scenario, 1, '--cleanup-only'), ['homepage', nas, mac])
    }
  })

  test('deploys and retries retire only unused tags after verification, including when a container is stopped', () => {
    assert.deepEqual(run('deploy'), ['update', 'homepage', nas, mac])
    assert.deepEqual(run('current'), ['homepage', nas, mac])
  })

  test('cleanup errors warn without blocking the other engine or contacting remote Docker contexts', () => {
    assert.deepEqual(run('nas-error'), ['update', 'homepage', nas, mac])
    assert.deepEqual(run('remote'), ['update', 'homepage', nas])
  })
}
