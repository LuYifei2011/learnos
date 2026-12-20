import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { legalFiles } from './scripts/notices.mjs'

// Never infer a public source location from a private checkout or its Git remote.
const source = process.env.LEARNOS_SOURCE_URL?.trim() || ''
if (source && source !== '/learnos-source.tar.gz') {
  const url = URL.parse(source)
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('LEARNOS_SOURCE_URL 需要不含凭据、查询参数和片段的 HTTPS 地址，或 /learnos-source.tar.gz。')
  }
}

export default defineConfig({
  plugins: [react(), legalFiles()],
  define: { __LEARNOS_SOURCE_URL__: JSON.stringify(source) },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'capture', test: /node_modules\/html-to-image\// },
            { name: 'math', test: /node_modules\/katex\// },
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
          ],
        },
      },
    },
  },
})
