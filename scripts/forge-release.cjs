const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { linuxGlibcVersion, nativeLayout } = require('./native-layout.cjs');

const supported = new Set(['win32-x64', 'linux-x64', 'darwin-arm64']);
const bundleId = 'org.stillvoice.workspace';

function portableWhisper(project, platform, arch) {
  return join(project, 'out', 'portable-speech', platform + '-' + arch, 'whisper');
}

function forgeRelease(project, platform, arch, env) {
  const target = platform + '-' + arch;
  const windows = platform === 'win32';
  const mac = platform === 'darwin';
  const version = require(join(project, 'package.json')).version;
  const icon = join(project, 'desktop', 'stillvoice' + (mac ? '.icns' : '.ico'));
  const linuxIcon = join(project, 'public', 'mark-512.png');
  const speech = windows ? join(project, 'resources', 'whisper') : portableWhisper(project, platform, arch);
  const bridge = join(project, 'resources', 'sysbridge');
  const native = nativeLayout(project, platform, arch);
  const discord = join(project, 'out', 'release-js', target, 'study-discord');
  const identity = env.STILLVOICE_MAC_SIGN_IDENTITY;
  const keychainProfile = env.STILLVOICE_MAC_NOTARY_PROFILE;
  if (mac && Boolean(identity) !== Boolean(keychainProfile)) {
    throw new Error('Provide both STILLVOICE_MAC_SIGN_IDENTITY and STILLVOICE_MAC_NOTARY_PROFILE for a signed Mac release.');
  }

  const libc = linuxGlibcVersion(platform);
  const linuxLibraries = ['libasound2t64 | libasound2', 'libstdc++6'];
  if (libc) linuxLibraries.push(`libc6 (>= ${libc})`);
  const makers = windows ? [{
    name: '@electron-forge/maker-squirrel', config: {
      name: 'StillVoiceWorkspace', setupExe: 'StillVoice-Workspace-Setup.exe', setupIcon: icon,
    },
  }] : mac ? [{
    name: '@electron-forge/maker-dmg', config: { format: 'UDZO' },
  }] : [
    { name: '@electron-forge/maker-deb', config: { options: {
      icon: linuxIcon, categories: ['Education', 'Accessibility'], depends: linuxLibraries,
    } } },
    { name: '@electron-forge/maker-rpm', config: { options: { icon: linuxIcon, categories: ['Education', 'Accessibility'] } } },
  ];
  const variant = windows ? '' : '-' + target + (mac && !identity ? '-unsigned' : '');
  const packagerConfig = {
    asar: true,
    prune: false,
    executableName: platform === 'linux' ? 'stillvoice-workspace' : 'StillVoiceWorkspace',
    ...(windows || mac ? { icon } : {}),
    extraResource: [speech, ...(windows ? [bridge] : []), discord, join(native, 'terminal'), join(native, 'voice'), join(native, 'affect-runtime'),
      ...(existsSync(join(project, 'resources', 'affect')) ? [join(project, 'resources', 'affect')] : []),
      ...(existsSync(join(project, 'resources', 'attendance', 'face_detection_yunet_2023mar.onnx')) ? [join(project, 'resources', 'attendance')] : [])],
    ignore: [
      /^\/src\/(?!core(?:\/|$))/,
      /^\/src\/core\/(?!workspace\.mjs$)/,
      /^\/(public|tests|resources|out|scripts|SysBridge|build-speech|node_modules)(\/|$)/,
      /^\/vite\.config\.js$/, /^\/(?:index|overlay)\.html$/, /^\/preview.*\.log$/,
    ],
  };
  if (mac) {
    packagerConfig.appBundleId = bundleId;
    packagerConfig.usageDescription = {
      Camera: 'StillVoice uses your camera for the gaze, blink and hand controls that you turn on.',
      Microphone: 'StillVoice uses your microphone for local dictation, voice commands and recordings that you start.',
    };
    if (identity) {
      packagerConfig.osxSign = { identity };
      packagerConfig.osxNotarize = { keychainProfile };
    }
  }

  return {
    outDir: join('out', 'v' + version + variant),
    hooks: {
      generateAssets: async (_config, requestedPlatform, requestedArch) => {
        if (requestedPlatform !== platform || requestedArch !== arch) {
          throw new Error('Build on a host with the same platform and architecture as the package.');
        }
        if (!supported.has(target)) throw new Error('Supported package targets are Windows x64, Linux x64 and macOS arm64.');
        const required = [join(speech, windows ? 'whisper-cli.exe' : 'whisper-cli'), join(speech, 'ggml-tiny.en.bin')];
        if (windows) required.push(join(bridge, 'SysBridge.exe'));
        for (const file of required) {
          if (!existsSync(file)) throw new Error('Missing ' + file + '. Run ' + (windows ? 'npm run make' : 'npm run make:portable') + '.');
        }
        const { stageNativeResources } = await import('./stage-native-resources.mjs');
        const { stageDiscordRuntime } = await import('./stage-discord-runtime.mjs');
        await stageNativeResources(project, platform, arch);
        await stageDiscordRuntime(project, discord);
      },
      postPackage: async (_config, { outputPaths }) => {
        if (!libc) return;
        const { verifyLinuxAbi } = await import('./verify-linux-abi.mjs');
        for (const path of outputPaths) await verifyLinuxAbi(path, libc);
      },
    },
    packagerConfig,
    makers,
  };
}

module.exports = { forgeRelease, portableWhisper };
