const { createHash } = require('node:crypto')
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

function linuxGlibcVersion(platform) {
  if (platform !== 'linux') return undefined
  const version = process.report?.getReport().header.glibcVersionRuntime
  return /^\d+\.\d+$/.test(version ?? '') ? version : undefined
}

function nativeLayout(project, platform, arch) {
  const digest = createHash('sha256')
  if (platform === 'linux') digest.update(linuxGlibcVersion(platform) ?? 'unknown-glibc')
  for (const name of ['package-lock.json', 'desktop/voice-model.json', 'desktop/wake-model.json', 'desktop/affect-models.json',
    'scripts/native-layout.cjs', 'scripts/stage-native-resources.mjs']) {
    digest.update(readFileSync(join(project, name)))
  }
  for (const name of ['voice-model', 'wake-model']) {
    const manifest = require(join(project, 'desktop', name + '.json'))
    const source = join(project, 'resources', 'voice', manifest.directory)
    digest.update(existsSync(source) ? 'present' : 'absent')
  }
  return join(project, 'out', 'native-resources', platform + '-' + arch + '-' + digest.digest('hex').slice(0, 18))
}

module.exports = { linuxGlibcVersion, nativeLayout }
