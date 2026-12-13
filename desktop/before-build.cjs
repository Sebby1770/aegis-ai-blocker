const { readFile } = require('node:fs/promises')
const path = require('node:path')

// Vite already bundled the renderer. Tell electron-builder we handle
// dependencies ourselves so it cannot fall back to collecting the web
// project's node_modules when the staged desktop app has none.
module.exports = async function beforeBuild({ appDir }) {
  const pkg = JSON.parse(await readFile(path.join(appDir, 'package.json'), 'utf8'))
  if (
    pkg.main !== 'desktop/main.mjs' ||
    Object.keys(pkg.dependencies ?? {}).length ||
    Object.keys(pkg.optionalDependencies ?? {}).length
  ) {
    throw new Error('Expected the dependency-free staged desktop app.')
  }
  return false
}
