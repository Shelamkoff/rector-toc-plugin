import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFile, mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const deps = join(root, '.deps')
const rector = join(deps, 'editor')
const distribution = join(deps, 'distribution', 'packages')
const typescript = join(rector, 'node_modules/typescript/bin/tsc')
const vite = join(rector, 'node_modules/vite/bin/vite.js')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const tempParent = await realpath(tmpdir())
const temp = await mkdtemp(join(tempParent, 'rector-toc-consumer-'))
const consumer = join(temp, 'consumer')

async function run(command, args, cwd) {
  try {
    const { stdout } = await exec(command, args, { cwd, timeout: 180_000, maxBuffer: 16_000_000 })
    return stdout.trim()
  } catch (error) {
    throw new Error(
      'Command failed: ' + command + ' ' + args.join(' ') +
      '\nstdout:\n' + (error.stdout ?? '') + '\nstderr:\n' + (error.stderr ?? ''),
      { cause: error },
    )
  }
}
async function pack(directory) {
  const output = await run(npm, ['pack', '--silent', '--ignore-scripts', '--pack-destination', temp], directory)
  const name = output.split(/\r?\n/).at(-1)
  if (!name?.endsWith('.tgz')) throw new Error('npm pack did not return a tarball: ' + output)
  return join(temp, name)
}

try {
  const packages = []
  for (const directory of [rector, join(rector, 'packages', 'model'),
    join(distribution, 'renderer'), join(distribution, 'renderer-paragraph'),
    join(deps, 'renderer-toc'), root]) {
    packages.push(await pack(directory))
  }
  await mkdir(consumer)
  await writeFile(join(consumer, 'package.json'), JSON.stringify({
    name: 'rector-toc-packed-consumer',
    version: '1.0.0',
    private: true,
    type: 'module',
  }))
  await run(npm, ['install', '--ignore-scripts', '--legacy-peer-deps', '--no-audit', '--no-fund', ...packages], consumer)
  await copyFile(join(root, 'test/consumer-check.mjs'), join(consumer, 'check.mjs'))
  await copyFile(join(root, 'test/consumer-check.ts'), join(consumer, 'check.ts'))
  console.log(await run(process.execPath, ['check.mjs'], consumer))
  await run(process.execPath, [
    typescript, '--noEmit', '--strict', '--skipLibCheck', 'false',
    '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
    '--target', 'ES2022', 'check.ts',
  ], consumer)
  console.log('packed consumer: public TypeScript declarations valid')
  await writeFile(join(consumer, 'index.html'), '<script type="module" src="./style-check.mjs"></script>')
  await writeFile(join(consumer, 'style-check.mjs'), `
    import { createTocPlugin, createTocSource } from '@shelamkoff/rector-toc-plugin'
    import { createTocRenderer } from '@shelamkoff/rector-renderer-toc'
    const source = createTocSource()
    document.body.dataset.tocEditorStyle = createTocPlugin({ source }).styles[0]
    document.body.dataset.tocRendererStyle = createTocRenderer({ source }).styles[0]
  `)
  await run(process.execPath, [vite, 'build'], consumer)
  const assets = join(consumer, 'dist/assets')
  const stylesheets = (await readdir(assets)).filter(name => name.endsWith('.css'))
  const contents = await Promise.all(stylesheets.map(name => readFile(join(assets, name), 'utf8')))
  if (!contents.some(css => css.includes('.rector-toc'))) {
    throw new Error('Vite must emit a separate TOC stylesheet for the packed consumer')
  }
  console.log('packed consumer: Vite emits a separate TOC stylesheet')
} finally {
  const checked = await realpath(temp)
  if (dirname(checked) !== tempParent || !basename(checked).startsWith('rector-toc-consumer-')) {
    throw new Error('Unexpected temporary consumer path')
  }
  await rm(checked, { recursive: true, force: true })
}
