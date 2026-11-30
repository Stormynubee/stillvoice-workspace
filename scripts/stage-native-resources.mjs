import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nativeLayout } from './native-layout.cjs'
import commandPack from '../desktop/voice-model.json' with { type: 'json' }
import wakePack from '../desktop/wake-model.json' with { type: 'json' }

const projectRoot = fileURLToPath(new URL('../', import.meta.url))

async function stagePackage(source, destination, directories) {
  await mkdir(destination, { recursive: true })
  for (const name of ['package.json', 'LICENSE', ...directories]) {
    const path = join(source, name)
    if (!existsSync(path)) continue
    await mkdir(dirname(join(destination, name)), { recursive: true })
    await cp(path, join(destination, name), {
      recursive: true,
      filter: file => !/\.(?:pdb|o|obj|map)$/i.test(file),
    })
  }
}

function keepRuntime(file, platform, arch) {
  const normal = file.replaceAll('\\', '/')
  const marker = '/bin/napi-v6/'
  const at = normal.indexOf(marker)
  if (at !== -1) {
    const rest = normal.slice(at + marker.length)
    if (rest && !rest.startsWith(platform + '/' + arch)) return false
  }
  return !/\.(?:pdb|map)$/i.test(file)
}

async function stageAffectRuntime(packages, destination, platform, arch) {
  const runtime = join(packages, 'onnxruntime-node')
  const common = join(packages, 'onnxruntime-common')
  if (!existsSync(join(runtime, 'package.json')) || !existsSync(join(common, 'package.json'))) {
    throw new Error('Install onnxruntime-node before staging the affect engine.')
  }
  const modules = join(destination, 'node_modules')
  await mkdir(modules, { recursive: true })
  await cp(runtime, join(modules, 'onnxruntime-node'), {
    recursive: true,
    filter: file => keepRuntime(file, platform, arch),
  })
  await cp(common, join(modules, 'onnxruntime-common'), {
    recursive: true,
    filter: file => !/\.(?:pdb|map)$/i.test(file),
  })
}

async function stagePack(project, output, pack) {
  const source = join(project, 'resources', 'voice', pack.directory)
  if (!existsSync(source)) return
  const target = join(output, 'voice', pack.directory)
  await mkdir(target, { recursive: true })
  for (const [name, expected] of Object.entries(pack.files)) {
    const file = join(source, name)
    const content = await readFile(file)
    if (createHash('sha256').update(content).digest('hex') !== expected) throw new Error('Model pack checksum mismatch for ' + name)
    await copyFile(file, join(target, name))
  }
  if (pack.keyword) await writeFile(join(target, 'stillvoice-keyword.txt'), pack.keyword + '\n')
}

export async function stageNativeResources(project = projectRoot, platform = process.platform, arch = process.arch) {
  if (platform !== process.platform || arch !== process.arch) throw new Error('Stage native resources on a host matching the package platform and architecture.')
  if (!['win32', 'darwin', 'linux'].includes(platform)) throw new Error('Unsupported native resource platform.')
  const target = nativeLayout(project, platform, arch)
  const marker = join(target, '.complete')
  if (existsSync(marker)) return target
  const parent = dirname(target)
  await mkdir(parent, { recursive: true })
  const temporary = await mkdtemp(join(parent, '.building-'))
  try {
    const packages = join(project, 'node_modules')
    const pty = join(packages, 'node-pty')
    const prebuild = join('prebuilds', platform + '-' + arch)
    const binary = platform === 'win32' ? 'conpty.node' : 'pty.node'
    if (!existsSync(join(pty, prebuild, binary)) && !existsSync(join(pty, 'build', 'Release', binary))) {
      throw new Error('Install node-pty for this machine before staging the terminal.')
    }
    await stagePackage(pty, join(temporary, 'terminal', 'node_modules', 'node-pty'), ['lib', prebuild, join('build', 'Release')])

    const voice = join(temporary, 'voice', 'node_modules')
    const nativeVoice = 'sherpa-onnx-' + (platform === 'win32' ? 'win' : platform) + '-' + arch
    await mkdir(voice, { recursive: true })
    await cp(join(packages, 'sherpa-onnx-node'), join(voice, 'sherpa-onnx-node'), { recursive: true })
    await cp(join(packages, nativeVoice), join(voice, nativeVoice), { recursive: true })
    await Promise.all([stagePack(project, temporary, commandPack), stagePack(project, temporary, wakePack)])
    await stageAffectRuntime(packages, join(temporary, 'affect-runtime'), platform, arch)
    await writeFile(join(temporary, '.complete'), platform + '-' + arch + '\n')
    try {
      await rename(temporary, target)
    } catch (error) {
      if (!existsSync(marker)) {
        if (error.code !== 'EPERM' && error.code !== 'EBUSY') throw error
        // Windows can refuse to rename a directory while it scans a freshly copied native module.
        await cp(temporary, target, { recursive: true })
        await rm(temporary, { recursive: true, force: true })
      }
    }
    return target
  } finally {
    if (existsSync(temporary)) {
      const temporaryPath = await realpath(temporary)
      const entry = relative(await realpath(parent), temporaryPath)
      if (entry.startsWith('.building-') && !isAbsolute(entry) && dirname(entry) === '.') {
        await rm(temporaryPath, { recursive: true, force: true })
      }
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log('Staged native resources in ' + await stageNativeResources())
}
