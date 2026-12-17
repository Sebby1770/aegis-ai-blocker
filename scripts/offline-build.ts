import { createHash } from 'node:crypto'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Resolve the complete import graph at build time, including routes that have
// never been visited. Do not crawl the production site or its API endpoints.
export function offlineBuild(): Plugin {
  return {
    name: 'aegis-offline',
    apply: 'build',
    enforce: 'post',
    async writeBundle(options, bundle) {
      if (!options.dir) throw new Error('Missing web output directory.')
      const out = options.dir
      await copyFile('output/proof/Aegis-Planner.html', resolve(out, 'Aegis-Planner.html'))
      const manifest = JSON.parse(await readFile(resolve(out, 'manifest.webmanifest'), 'utf8'))
      const files = new Set<string>([
        'index.html',
        'Aegis-Planner.html',
        'manifest.webmanifest',
        'favicon.svg',
        ...manifest.icons.map(({ src }: { src: string }) => src.slice(1)),
        ...Object.keys(bundle).filter((key) => key.startsWith('assets/') && !key.endsWith('.map')),
      ])
      const entries = await Promise.all(
        [...files].sort().map(async (name) => {
          if (!/^(assets\/)?[a-zA-Z0-9._-]+$/.test(name) || name.includes('..')) {
            throw new Error('Unexpected offline asset ' + name)
          }
          const data = await readFile(resolve(out, name))
          return ['/' + name, 'sha256-' + createHash('sha256').update(data).digest('base64')]
        }),
      )
      const worker = await readFile('scripts/offline-worker.js', 'utf8')
      const body = 'const FILES = ' + JSON.stringify(Object.fromEntries(entries)) + '\n' + worker
      const id = createHash('sha256').update(body).digest('hex')
      await writeFile(resolve(out, 'sw.js'), "const CACHE = 'aegis-shell-" + id + "'\n" + body)
    },
  }
}
