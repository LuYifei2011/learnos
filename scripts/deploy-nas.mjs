import { execFileSync } from 'node:child_process'
import { closeSync, mkdtempSync, openAsBlob, openSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const stackName = 'learnos'
const platform = 'linux/amd64'
const revisionLabel = 'org.opencontainers.image.revision'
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

async function deploy(checkOnly) {
  const reference = process.env.PORTAINER_TOKEN_REF
  if (!reference?.startsWith('op://')) throw new Error('请在 .env.deploy.local 设置 PORTAINER_TOKEN_REF。')
  const portainer = serviceUrl(process.env.PORTAINER_URL ?? 'http://192.168.2.2:8181/portainer', 'PORTAINER_URL')
  const site = serviceUrl(process.env.LEARNOS_NAS_URL ?? 'http://192.168.2.2:8360', 'LEARNOS_NAS_URL')
  const token = execFileSync('op', ['read', reference], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] }).trim()
  if (!token) throw new Error('1Password 返回了空的 Portainer 令牌。')

  async function api(path, { timeout = 15_000, ...options } = {}) {
    const response = await fetch(`${portainer}/api${path}`, {
      ...options, headers: { ...options.headers, 'X-API-Key': token },
      redirect: 'error', signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok) {
      await response.body?.cancel()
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
  const previousImage = matches[0][2]
  const filters = encodeURIComponent(JSON.stringify({
    label: [`com.docker.compose.project=${stackName}`, `com.docker.compose.service=${stackName}`],
  }))

  async function verify(image) {
    let status = '等待容器启动'
    for (let attempt = 0; attempt < 25; attempt++) {
      const containers = await read(`${dockerPath}/containers/json?all=true&filters=${filters}`)
      const container = containers.find((entry) => entry.Image === image)
      if (container) {
        const { State } = await read(`${dockerPath}/containers/${container.Id}/json`)
        status = State.Health?.Status ?? State.Status
        if (State.Running && status === 'healthy') {
          const page = await fetch(site, { redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => null)
          if (page?.ok && (await page.text()).includes('<title>LearnOS')) return
          status = '容器健康，站点首页未返回 LearnOS'
        }
      }
      if (checkOnly) break
      await delay(3000)
    }
    throw new Error(`未能验证 ${image}（${status}）。请检查 Portainer 中的容器状态和日志。`)
  }

  if (checkOnly) {
    await verify(previousImage)
    console.log(`检查通过，${previousImage} 在 ${site} 正常运行。`)
    return
  }

  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  const image = `local/learnos:git-${revision}`
  if (previousImage === image) {
    await verify(image)
    console.log(`NAS 已运行 ${image}，健康检查通过。`)
    return
  }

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
  console.log(`正在更新 ${stackName}。旧镜像为 ${previousImage}。`)
  try {
    const response = await api(`${stackPath}?endpointId=${endpoint}`, {
      method: 'PUT', timeout: 180_000, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ StackFileContent: compose, Env: current.env, PullImage: false }),
    })
    await response.body?.cancel()
    await verify(image)
  } catch (error) {
    throw new Error(`${error.message} 旧镜像为 ${previousImage}。请先核对线上堆栈状态。`)
  }
  console.log(`已部署 ${image}，健康检查通过。${site}`)
}

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log('npm run deploy:nas [-- --check]  部署当前 Git 提交，或只读检查 NAS。')
} else if (args.length === 0 || (args.length === 1 && args[0] === '--check')) {
  try {
    await deploy(args[0] === '--check')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
} else {
  console.error('用法：npm run deploy:nas [-- --check]')
  process.exitCode = 1
}
