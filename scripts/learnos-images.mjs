import { execFileSync } from 'node:child_process'

export const revisionLabel = 'org.opencontainers.image.revision'
export const imageTag = revision => `local/learnos:git-${revision}`
const managed = /^local\/learnos:git-([0-9a-f]{40})$/
export const imageRevision = tag => tag.match(managed)?.[1]

// Include stopped containers. A tag may have moved since a container was
// created, so protect both the configured name and the actual image ID.
export function unusedImages({ images, containers }, revision, ancestors) {
  const used = new Set([imageTag(revision)])
  for (const { Image, ImageID } of containers) {
    if (!ImageID) throw new Error('无法确认容器使用的镜像 ID。')
    used.add(ImageID)
    used.add(Image)
  }
  // Docker Desktop can list multiple rows for aliases of the same image.
  for (const { Id, RepoTags } of images) {
    if (RepoTags?.some(tag => used.has(tag))) used.add(Id)
  }
  const candidates = new Map()
  for (const { Id, RepoTags, Labels } of images) {
    const commit = Labels?.[revisionLabel]
    if (!Id || !ancestors.has(commit) || used.has(Id)) continue
    const tag = imageTag(commit)
    if (managed.test(tag) && RepoTags?.includes(tag)) candidates.set(tag, Id)
  }
  return candidates
}

function nasEngine({ dockerPath, read, api }) {
  const query = encodeURIComponent(JSON.stringify({ reference: ['local/learnos'] }))
  return {
    async inventory() {
      const images = await read(`${dockerPath}/images/json?filters=${query}`)
      const containers = await read(`${dockerPath}/containers/json?all=true`)
      return { images, containers }
    },
    async remove(tag, id) {
      const response = await api(`${dockerPath}/images/${tag}?force=false&noprune=true`, {
        method: 'DELETE', timeout: 45_000,
      })
      const result = await response.json()
      if (!result.some(entry => entry.Untagged === tag || entry.Deleted === id))
        throw new Error(`未确认移除 ${tag}。`)
    },
  }
}

function macEngine() {
  const cli = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 45_000 }).trim()
  const context = cli('context', 'show')
  const host = cli('context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}')
  const docker = (...args) => cli('--context', context, ...args)
  if (!host.startsWith('unix://') || docker('info', '--format', '{{.OperatingSystem}}') !== 'Docker Desktop')
    throw new Error('当前 Docker 上下文未指向本机 Docker Desktop。')
  return {
    inventory() {
      const tags = docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', 'local/learnos')
        .split('\n').filter(tag => managed.test(tag))
      if (!tags.length) return { images: [], containers: [] }
      const format = `{{.Id}} {{with .Config.Labels}}{{index . "${revisionLabel}"}}{{end}}`
      const images = docker('image', 'inspect', '--format', format, ...tags).split('\n').map((row, i) => {
        const [Id, revision] = row.split(' ')
        return { Id, RepoTags: [tags[i]], Labels: { [revisionLabel]: revision } }
      })
      const ids = docker('container', 'ls', '-aq', '--no-trunc').split('\n').filter(Boolean)
      const containers = ids.length ? docker('container', 'inspect', '--format', '{{.Image}} {{.Config.Image}}', ...ids)
        .split('\n').map(row => {
          const [ImageID, Image] = row.split(' ')
          return { ImageID, Image }
        }) : []
      return { images, containers }
    },
    remove: tag => docker('image', 'rm', '--no-prune', tag),
  }
}

export async function cleanEngine(engine, revision, ancestors) {
  const inspect = async () => unusedImages(await engine.inventory(), revision, ancestors)
  const candidates = await inspect()
  let removed = 0
  for (const [tag, id] of candidates) {
    // A concurrent build or container start can change either reference.
    if ((await inspect()).get(tag) !== id) continue
    await engine.remove(tag, id)
    removed++
  }
  return removed
}

export async function cleanImages(revision, root, nas) {
  // Never discard a newer deployment in progress, a branch build or an
  // unknown revision (e.g. with a shallow checkout).
  const history = execFileSync('git', ['rev-list', '--skip=1', revision], { cwd: root, encoding: 'utf8' })
  const ancestors = new Set(history.split('\n').filter(Boolean))
  const failures = []
  for (const [name, create] of [['NAS', () => nasEngine(nas)], ['Mac', macEngine]]) {
    try {
      const engine = create()
      const count = await cleanEngine(engine, revision, ancestors)
      console.log(`${name} 已清理 ${count} 个未使用的 LearnOS 旧镜像。`)
      if (count) {
        const remaining = unusedImages(await engine.inventory(), revision, ancestors)
        if (remaining.size) throw new Error(`复查时仍有 ${remaining.size} 个旧镜像待清理。`)
      }
    } catch (error) {
      failures.push(`${name} 旧镜像清理未完成。${error.message}`)
    }
  }
  if (failures.length) throw new Error(failures.join('\n'))
}
