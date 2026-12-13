import { performance } from 'node:perf_hooks'
import { cpus, platform, arch } from 'node:os'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
})
try {
  const { compileImpact } = await server.ssrLoadModule('/src/lib/impact.ts')
  const { defaultSettings } = await server.ssrLoadModule('/src/lib/rules-storage.ts')
  const settings = {
    ...defaultSettings(),
    blockDomains: Array.from({ length: 1000 }, (_, i) => 'team' + i + '.example'),
    allowDomains: Array.from({ length: 500 }, (_, i) => 'api.team' + i + '.example'),
    mustWork: Array.from({ length: 500 }, (_, i) => 'api.team' + i + '.example'),
  }
  const trial = () => {
    const start = performance.now()
    const model = compileImpact(settings)
    for (const target of ['browser', 'desktop']) {
      if (model.check(target).some((c) => c.verdict !== 'pass'))
        throw new Error('Invalid benchmark outcome')
    }
    return performance.now() - start
  }
  const coldMs = trial()
  const samples = Array.from({ length: 1000 }, trial).sort((a, b) => a - b)
  const result = {
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0]?.model,
    node: process.version,
    entries: 2000,
    runs: samples.length,
    coldMs,
    p50Ms: samples[499],
    p95Ms: samples[949],
  }
  await mkdir('output/proof', { recursive: true })
  await writeFile('output/proof/impact-benchmark.json', JSON.stringify(result, null, 2))
  console.log(result)
} finally {
  await server.close()
}
