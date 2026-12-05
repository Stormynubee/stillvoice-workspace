const fs = require('node:fs');
const path = require('node:path');

const speech = path.join(__dirname, 'resources', 'whisper');
const bridge = path.join(__dirname, 'resources', 'sysbridge');
module.exports = {
  outDir: path.join('out', 'v' + require('./package.json').version),
  hooks: {
    generateAssets: (_config, platform, arch) => {
      if (platform !== 'win32' || arch !== 'x64') throw new Error('Build the Windows x64 release with npm run make.');
      for (const file of [path.join(bridge, 'SysBridge.exe'), path.join(speech, 'whisper-cli.exe'),
        path.join(speech, 'ggml-tiny.en.bin')]) {
        if (!fs.existsSync(file)) throw new Error('Missing release resource ' + file + '. Run npm run make.');
      }
    },
  },
  packagerConfig: {
    asar: true,
    prune: false,
    executableName: 'StillVoiceWorkspace',
    icon: path.join(__dirname, 'desktop', 'stillvoice.ico'),
    extraResource: [speech, bridge],
    ignore: [
      /^\/src\/(?!core(?:\/|$))/,
      /^\/src\/core\/(?!workspace\.mjs$)/,
      /^\/(public|tests|resources|out|scripts|SysBridge|build-speech|node_modules)(\/|$)/, /^\/vite\.config\.js$/, /^\/(?:index|overlay)\.html$/, /^\/preview.*\.log$/],
  },
  makers: [{ name: '@electron-forge/maker-squirrel', config: {
    name: 'StillVoiceWorkspace', setupExe: 'StillVoice-Workspace-Setup.exe',
    setupIcon: path.join(__dirname, 'desktop', 'stillvoice.ico'),
  } }],
};
