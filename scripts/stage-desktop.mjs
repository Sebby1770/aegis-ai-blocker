import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'

// Stage an app with no runtime npm dependencies. The shell uses only Electron
// and Node built-ins; web-only server dependencies never enter the installers.
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
await rm('desktop/app', { recursive: true, force: true })
await mkdir('desktop/app/desktop', { recursive: true })
await cp('dist-desktop', 'desktop/app/dist-desktop', { recursive: true })
for (const file of ['main.mjs', 'security.mjs', 'preload.cjs'])
  await cp(`desktop/${file}`, `desktop/app/desktop/${file}`)
await writeFile(
  'desktop/app/package.json',
  JSON.stringify(
    {
      name: 'aegis-ai-blocker',
      version: pkg.version,
      productName: 'Aegis AI Blocker',
      description: 'Choose where AI belongs on your computer.',
      author: 'Aegis',
      type: 'module',
      main: 'desktop/main.mjs',
      license: 'UNLICENSED',
    },
    null,
    2,
  ) + '\n',
)
