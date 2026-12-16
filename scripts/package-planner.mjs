// One file, no server, no external scripts, fonts, network calls or credentials.
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import react from '@vitejs/plugin-react'
import { build } from 'vite'

const result = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  plugins: [react()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    write: false,
    minify: true,
    lib: { entry: 'src/portable.tsx', formats: ['iife'], name: 'AegisPlanner' },
  },
})
const files = [result].flat().flatMap((r) => r.output)
const style = files.find((o) => o.fileName.endsWith('.css'))?.source
const script = files.find((o) => o.type === 'chunk')?.code
if (files.length !== 2 || !script || !style || /<\/script/i.test(script) || /<\/style/i.test(style))
  throw Error('Unexpected portable output')
const hash = (s) => createHash('sha256').update(s).digest('base64')
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aegis · Offline policy planner</title><style>${style}</style></head>
<body><div id="root"></div><noscript>Enable JavaScript to run the offline planner.</noscript>
<script>${script}</script></body></html>`
await mkdir('output/proof', { recursive: true })
await writeFile('output/proof/Aegis-Planner.html', html)
console.log('Offline planner built in output/proof/Aegis-Planner.html')
