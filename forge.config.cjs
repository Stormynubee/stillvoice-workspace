const fs = require('node:fs');
const path = require('node:path');

const speech = path.join(__dirname, 'resources', 'whisper');
const withSpeech = fs.existsSync(path.join(speech, 'whisper-cli.exe'));
module.exports = {
  outDir: path.join('out', 'v' + require('./package.json').version),
  packagerConfig: {
    asar: true,
    prune: false,
    executableName: 'StillVoiceWorkspace',
    icon: path.join(__dirname, 'desktop', 'stillvoice.ico'),
    extraResource: withSpeech ? [speech] : [],
    ignore: [/^\/(src|public|tests|resources|out|scripts|build-speech|node_modules)(\/|$)/, /^\/vite\.config\.js$/, /^\/index\.html$/, /^\/preview.*\.log$/],
  },
  makers: [{ name: '@electron-forge/maker-squirrel', config: {
    name: 'StillVoiceWorkspace', setupExe: 'StillVoice-Workspace-Setup.exe',
    setupIcon: path.join(__dirname, 'desktop', 'stillvoice.ico'),
  } }],
};
