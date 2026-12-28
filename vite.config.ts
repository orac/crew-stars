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

/**
 * A hash of the code and its word lists, as only phones running the same can play
 * together. Not of the styles, so that a change of looks locks nobody out.
 */
const version = () => {
  const hash = createHash('sha256')
  const src = `${import.meta.dirname}/src`
  const files = readdirSync(src, {recursive: true, encoding: 'utf8'}).filter(name => /\.(ts|txt)$/.test(name))
  for (const name of files.sort()) hash.update(name).update(readFileSync(`${src}/${name}`))
  return hash.digest('hex').slice(0, 12)
}

// Relative asset paths, so the build works from any static host or subfolder
// (e.g. GitHub Pages project sites).
export default defineConfig({
  base: './',
  // Hashes don't say which of two versions is the older, so there's a time as well.
  define: {__VERSION__: JSON.stringify(version()), __BUILT__: `${Date.now()}`},
  plugins: [serviceWorker()],
  build: {rolldownOptions: {input: ['index.html', 'controls.html']}},
  // For `tailscale serve`, which gives phones HTTPS but only proxies to IPv4.
  server: {host: '127.0.0.1', allowedHosts: ['.ts.net']}
})
