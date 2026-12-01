import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { portableWhisper } from './forge-release.cjs';
import { linuxGlibcVersion } from './native-layout.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const platform = process.platform;
const arch = process.arch;
const target = platform + '-' + arch;
const require = createRequire(import.meta.url);
const speech = portableWhisper(root, platform, arch);
const engineVersion = '1.9.6';
const engineHash = '7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445';
const modelHash = 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b';
const digest = content => createHash('sha256').update(content).digest('hex');

function run(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(file + ' failed (' + (signal || code) + ').'));
    });
  });
}

async function makeEngine() {
  const tree = join(dirname(speech), 'whisper.cpp-' + engineVersion);
  const archive = join(dirname(speech), 'whisper.cpp-' + engineVersion + '.tar.gz');
  const libc = linuxGlibcVersion(platform);
  const output = join(tree, libc ? 'build-glibc-' + libc : 'build');
  const portableCpu = target === 'linux-x64'
    ? ['AVX', 'AVX2', 'AVX512', 'SSE42', 'BMI2', 'F16C', 'FMA'].map(flag => '-DGGML_' + flag + '=OFF')
    : [];
  let archiveData = await readFile(archive).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!archiveData || digest(archiveData) !== engineHash) {
    const response = await fetch('https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v' + engineVersion, {
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) throw new Error('Could not download whisper.cpp (HTTP ' + response.status + ').');
    archiveData = Buffer.from(await response.arrayBuffer());
    if (digest(archiveData) !== engineHash) throw new Error('The whisper.cpp archive failed verification.');
    await writeFile(archive, archiveData);
  }
  await mkdir(tree, { recursive: true });
  await run('tar', ['-xzf', archive, '--strip-components=1', '-C', tree]);
  await run('cmake', ['-S', tree, '-B', output, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF',
    '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON', '-DWHISPER_BUILD_SERVER=OFF',
    '-DGGML_NATIVE=OFF', '-DGGML_METAL=OFF', '-DGGML_OPENMP=OFF', ...portableCpu]);
  await run('cmake', ['--build', output, '--target', 'whisper-cli', '--config', 'Release', '--parallel', '4']);
  await copyFile(join(output, 'bin', 'whisper-cli'), join(speech, 'whisper-cli'));
  await chmod(join(speech, 'whisper-cli'), 0o755);
  await copyFile(join(tree, 'LICENSE'), join(speech, 'LICENSE-whisper.txt'));
}

if (!['darwin-arm64', 'linux-x64'].includes(target)) throw new Error('Run this on macOS arm64 or Linux x64. On Windows use npm run make.');
const model = join(root, 'resources', 'whisper', 'ggml-tiny.en.bin');
if (digest(await readFile(model)) !== modelHash) throw new Error('The shipped Whisper model failed verification.');
await mkdir(speech, { recursive: true });
await makeEngine();
await copyFile(model, join(speech, 'ggml-tiny.en.bin'));
await run(process.execPath, [join(root, 'scripts', 'Setup-VoicePack.mjs')]);
await run(process.execPath, [join(root, 'scripts', 'Setup-WakePack.mjs')]);
await run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);
const forge = join(dirname(require.resolve('@electron-forge/cli/package.json')), 'dist', 'electron-forge.js');
const args = process.argv.slice(2);
const action = args[0] === '--package-only' ? (args.shift(), 'package') : 'make';
await run(process.execPath, [forge, action, '--platform', platform, '--arch', arch, ...args]);
