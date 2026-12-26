import {createHash} from 'node:crypto'
import {readdirSync, readFileSync} from 'node:fs'
import {defineConfig, type Plugin} from 'vite'

/** Tells the service worker what there is to keep a copy of. */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const hash = createHash('sha256')
      for (const file of Object.values(bundle)) hash.update(file.type === 'chunk' ? file.code : file.source)
      const extras = readdirSync('public').filter(name => name !== 'card.png')
      for (const name of extras) hash.update(readFileSync(`public/${name}`))
      const files = ['./', ...Object.keys(bundle).filter(name => name !== 'index.html'), ...extras]
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source:
          `const FILES = ${JSON.stringify(files)}\nconst VERSION = '${hash.digest('hex').slice(0, 12)}'\n` +
          readFileSync('src/sw.js', 'utf8')
      })
    }
  }
})

// Relative asset paths, so the build works from any static host or subfolder
// (e.g. GitHub Pages project sites).
export default defineConfig({base: './', plugins: [serviceWorker()]})
