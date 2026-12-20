import { readdirSync, readFileSync } from 'node:fs'

const read = file => readFileSync(file, 'utf8').trimEnd()
const fallback = new Set(['rehype-katex', 'remark-math'])

// Include the production dependency tree, even packages used only by the server.
// Minification removes many upstream copyright headers from the browser bundle.
export function thirdPartyNotices() {
  const sections = [
    read('THIRD_PARTY_NOTICES.md'),
    read('LICENSES/Apache-2.0.txt'),
    read('LICENSES/holiday-cn.txt'),
    read('LICENSES/KaTeX-fonts.txt'),
  ]
  for (const [path, entry] of Object.entries(JSON.parse(read('package-lock.json')).packages)) {
    if (!path || entry.dev) continue
    const { name, version } = JSON.parse(read(path + '/package.json'))
    if (version !== entry.version) throw new Error(`${path} 与锁文件不一致，请运行 npm ci。`)
    const files = readdirSync(path).filter(file => /^(licen[sc]e|notice|copying|copyright)(\.|$)/i.test(file)).sort()
    const texts = files.map(file => read(path + '/' + file))
    if (!texts.length && fallback.has(name) && entry.license === 'MIT') texts.push(read('LICENSES/remark-math.txt'))
    if (!texts.length || texts.some(text => !text.trim())) throw new Error(`请核对 ${name} 的第三方许可。`)
    sections.push([`${name}@${version} (${entry.license})`, ...texts].join('\n\n'))
  }
  return sections.join('\n\n----------------------------------------\n\n') + '\n'
}

export function legalFiles() {
  const files = {
    'LICENSE.txt': read('LICENSE'),
    'PRIVACY.txt': read('PRIVACY.md'),
    'THIRD_PARTY_NOTICES.txt': thirdPartyNotices(),
  }
  return {
    name: 'learnos-legal-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url.slice(1)
        if (!Object.hasOwn(files, name)) return next()
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(files[name])
      })
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}
