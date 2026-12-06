import { afterEach, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { create, extract } from 'tar'

const temporary: string[] = []
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((folder) => rm(folder, { recursive: true, force: true })),
  )
})
it('supports the file-based archive API used by the desktop packager with patched tar', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aegis-archive-test-'))
  temporary.push(root)
  await mkdir(path.join(root, 'input'))
  await mkdir(path.join(root, 'output'))
  await writeFile(
    path.join(root, 'input', 'readme.txt'),
    'Aegis desktop helper',
  )
  const file = path.join(root, 'bundle.tar.gz')
  await create({ file, cwd: root, gzip: true, portable: true }, ['input'])
  await extract({ file, cwd: path.join(root, 'output'), strip: 1 })
  expect(await readFile(path.join(root, 'output', 'readme.txt'), 'utf8')).toBe(
    'Aegis desktop helper',
  )
})
