import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, mkdtempSync, openAsBlob, openSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { cleanImages, imageRevision, imageTag, revisionLabel } from './learnos-images.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const stackName = 'learnos'
const platform = 'linux/amd64'
const imageLine = /^( +image:[ \t]+)(local\/learnos:[\w.-]+)(?=[ \t]*(?:#.*)?\r?$)/gm

function serviceUrl(value, name) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} 必须是 HTTP(S) 根地址，可包含反向代理路径。`)
  }
  return url.href.replace(/\/$/, '')
}

function buildImage(revision, image, archive) {
  const source = join(archive, 'source.tar')
  execFileSync('git', ['archive', '--format=tar', `--output=${source}`, revision], { cwd: root })
  const input = openSync(source, 'r')
  try {
    execFileSync('docker', [
      'buildx', 'build', '--platform', platform, '--label', `${revisionLabel}=${revision}`,
      '--load', '--tag', image, '-',
    ], { cwd: root, stdio: [input, 'inherit', 'inherit'] })
  } finally {
    closeSync(input)
  }
  const tar = join(archive, 'learnos.tar')
  execFileSync('docker', ['image', 'save', '--platform', platform, '--output', tar, image], {
    cwd: root, stdio: 'inherit',
  })
  return tar
}

async function deploy(mode) {
  const checkOnly = mode === '--check'
  const cleanupOnly = mode === '--cleanup-only'
  const reference = process.env.PORTAINER_TOKEN_REF
  if (!reference?.startsWith('op://')) throw new Error('请在 .env.deploy.local 设置 PORTAINER_TOKEN_REF。')
  const portainer = serviceUrl(process.env.PORTAINER_URL ?? 'http://192.168.2.2:8181/portainer', 'PORTAINER_URL')
  const site = serviceUrl(process.env.LEARNOS_NAS_URL ?? 'http://192.168.2.2:8360', 'LEARNOS_NAS_URL')
  const keychain = process.platform === 'darwin'
  const service = 'LearnOS.Portainer'
  const account = createHash('sha256').update(JSON.stringify([portainer, reference])).digest('hex')
  function cachedToken() {
    try {
      return execFileSync('/usr/bin/security', ['find-generic-password', '-s', service, '-a', account, '-w'],
        { encoding: 'utf8', stdio: 'pipe' }).trim()
    } catch (error) {
      if (error.status === 44) return null // errSecItemNotFound
      throw new Error('无法读取部署令牌，请检查 macOS 钥匙串是否已解锁。')
    }
  }
  const cached = keychain && mode !== '--authorize' && cachedToken()
  let token = cached
  if (!token) {
    console.log('正在从 1Password 读取部署令牌。')
    token = execFileSync('op', ['read', reference], { encoding: 'utf8', stdio: 'pipe' }).trim()
  }
  if (!/^[!-~]+$/.test(token)) throw new Error('Portainer 令牌为空或格式无效。')

  async function api(path, { timeout = 15_000, ...options } = {}) {
    const response = await fetch(`${portainer}/api${path}`, {
      ...options, headers: { ...options.headers, 'X-API-Key': token },
      redirect: 'error', signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (cached && [401, 403].includes(response.status))
        throw new Error(`Portainer 返回 HTTP ${response.status}，请核对权限。令牌已更换时运行 npm run deploy:nas -- --authorize。`)
      throw new Error(`Portainer ${options.method ?? 'GET'} ${path} 返回 HTTP ${response.status}。`)
    }
    return response
  }

  const read = async (path) => (await api(path)).json()
  const stacks = (await read('/stacks')).filter((stack) => stack.Name === stackName &&
    (!process.env.PORTAINER_ENDPOINT_ID || String(stack.EndpointId) === process.env.PORTAINER_ENDPOINT_ID))
  if (stacks.length !== 1 || stacks[0].Type !== 2 || stacks[0].GitConfig) {
    throw new Error('需要唯一的文件型 Docker Compose learnos 堆栈。若有重名堆栈，请设置 PORTAINER_ENDPOINT_ID。')
  }
  const { Id: id, EndpointId: endpoint } = stacks[0]
  const stackPath = `/stacks/${id}`
  const dockerPath = `/endpoints/${endpoint}/docker`
  const snapshot = async () => {
    const [stack, file] = await Promise.all([
      read(`${stackPath}?endpointId=${endpoint}`), read(`${stackPath}/file`),
    ])
    return { compose: file.StackFileContent, env: stack.Env ?? [] }
  }
  const current = await snapshot()
  const matches = [...current.compose.matchAll(imageLine)]
  if (matches.length !== 1) throw new Error('线上 Compose 必须包含一处 local/learnos 镜像配置。')
  if (keychain && !cached) {
    // Pipe hex through stdin so the token never appears in argv or shell syntax.
    try {
      execFileSync('/usr/bin/security', ['-i'], {
        input: `add-generic-password -U -s ${service} -a ${account} -X ${Buffer.from(token).toString('hex')}\n`,
        stdio: 'pipe',
      })
      if (cachedToken() !== token) throw new Error()
    } catch {
      throw new Error('部署令牌写入钥匙串或回读验证失败，已停止。')
    }
    console.log('部署令牌已保存到 macOS 钥匙串并通过回读验证。')
  }
  if (mode === '--authorize') {
    console.log('LearnOS 堆栈访问验证通过。')
    return
  }
  const previousImage = matches[0][2]
  const filters = encodeURIComponent(JSON.stringify({
    label: [`com.docker.compose.project=${stackName}`, `com.docker.compose.service=${stackName}`],
  }))

  async function verify(image, revision) {
    let status = '等待容器启动'
    for (let attempt = 0; attempt < 25; attempt++) {
      const containers = await read(`${dockerPath}/containers/json?all=true&filters=${filters}`)
      const container = containers.find((entry) => entry.Image === image)
      if (container) {
        const { State, Config } = await read(`${dockerPath}/containers/${container.Id}/json`)
        status = State.Health?.Status ?? State.Status
        if (State.Running && status === 'healthy') {
          if (revision && Config?.Labels?.[revisionLabel] !== revision)
            throw new Error('运行中的 LearnOS 容器与待部署提交不匹配。')
          const page = await fetch(site, { redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => null)
          if (page?.ok && (await page.text()).includes('<title>LearnOS')) return
          status = '容器健康，站点首页未返回 LearnOS'
        }
      }
      if (checkOnly || cleanupOnly) break
      await delay(3000)
    }
    throw new Error(`未能验证 ${image}（${status}）。请检查 Portainer 中的容器状态和日志。`)
  }

  if (checkOnly) {
    await verify(previousImage)
    console.log(`检查通过，${previousImage} 在 ${site} 正常运行。`)
    return
  }

  async function finish(revision) {
    const image = imageTag(revision)
    await verify(image, revision)
    console.log(`NAS 已运行 ${image}，健康检查通过。${site}`)
    try {
      const running = [...(await snapshot()).compose.matchAll(imageLine)]
      if (running.length !== 1 || running[0][2] !== image)
        throw new Error('线上堆栈的镜像已改变。')
      await cleanImages(revision, root, { dockerPath, read, api })
    } catch (error) {
      if (cleanupOnly) throw error
      console.warn(`部署已成功，旧镜像清理未完成。${error.message}`)
    }
  }

  // A maintenance run must never deploy HEAD or retire the live revision.
  if (cleanupOnly) {
    const live = imageRevision(previousImage)
    if (!live) throw new Error('线上镜像缺少完整 Git 提交号，已取消清理。')
    return finish(live)
  }
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const image = imageTag(revision)
  if (previousImage === image) return finish(revision)

  const findImage = async () => {
    const query = encodeURIComponent(JSON.stringify({ reference: [image] }))
    const images = await read(`${dockerPath}/images/json?filters=${query}`)
    return images.find((entry) => entry.RepoTags?.includes(image))
  }
  let imported = await findImage()
  if (!imported) {
    const archive = mkdtempSync(join(tmpdir(), 'learnos-deploy-'))
    try {
      console.log(`从提交 ${revision.slice(0, 12)} 构建 ${platform} 镜像。`)
      const tar = buildImage(revision, image, archive)
      console.log('正在将镜像导入 NAS。')
      const response = await api(`${dockerPath}/images/load?quiet=1`, {
        method: 'POST', timeout: 300_000, headers: { 'Content-Type': 'application/x-tar' }, body: await openAsBlob(tar),
      })
      const events = (await response.text()).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      if (events.some((event) => event.error || event.errorDetail)) throw new Error('NAS Docker 镜像导入失败。')
      imported = await findImage()
    } finally {
      rmSync(archive, { recursive: true, force: true })
    }
  }
  if (imported?.Labels?.[revisionLabel] !== revision) throw new Error('NAS 上的镜像标签与待部署提交不匹配。')

  const latest = await snapshot()
  if (latest.compose !== current.compose || JSON.stringify(latest.env) !== JSON.stringify(current.env)) {
    throw new Error('构建期间线上堆栈配置已有变更，请重新运行。')
  }
  const compose = current.compose.replace(imageLine, (_, prefix) => `${prefix}${image}`)
  console.log(`正在更新 ${stackName} 至 ${image}。`)
  try {
    const response = await api(`${stackPath}?endpointId=${endpoint}`, {
      method: 'PUT', timeout: 180_000, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ StackFileContent: compose, Env: current.env, PullImage: false }),
    })
    await response.body?.cancel()
    await finish(revision)
  } catch (error) {
    throw new Error(`${error.message} 请核对线上堆栈状态和容器日志，修复后重新部署。`)
  }
}

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log('npm run deploy:nas  部署当前 Git 提交，验证通过后清理 NAS 和 Mac 上未使用的 LearnOS 旧镜像。')
  console.log('npm run deploy:nas -- --authorize  从 1Password 重新授权并更新 Mac 钥匙串，不部署。')
  console.log('npm run deploy:nas -- --check  只读检查 NAS，不部署或清理镜像。')
  console.log('npm run deploy:nas -- --cleanup-only  以线上版本为准清理旧镜像，不部署或重启服务。')
} else if (args.length === 0 || (args.length === 1 && ['--authorize', '--check', '--cleanup-only'].includes(args[0]))) {
  try {
    await deploy(args[0])
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
} else {
  console.error('用法：npm run deploy:nas [-- --authorize | --check | --cleanup-only]')
  process.exitCode = 1
}
