import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'

// Lets Node import a file's text with ?raw, as Vite does.
registerHooks({
  load: (url, context, nextLoad) => url.endsWith('?raw')
    ? {format: 'module', source: `export default ${JSON.stringify(readFileSync(new URL(url), 'utf8'))}`, shortCircuit: true}
    : nextLoad(url, context)
})
