import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cosine } from '../desktop/attendance-geometry.mjs';
import { loadAttendanceModels } from '../desktop/attendance-vision.mjs';

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stderr) : reject(new Error(stderr || `${command} exited ${code}`)));
  });
}

const directory = await mkdtemp(join(tmpdir(), 'stillvoice-attendance-measure-'));
const models = await loadAttendanceModels(fileURLToPath(new URL('../resources/attendance/', import.meta.url)));
try {
  const blank = await models.inspect(new Uint8Array(320 * 320 * 4), 320, 320);
  const samplePath = join(directory, 'sample.rgba');
  await run('curl.exe', ['--fail', '--silent', '--show-error', '-L', '-o', join(directory, 'sample.jpg'), 'https://raw.githubusercontent.com/opencv/opencv/4.x/samples/data/lena.jpg']);
  await run('ffmpeg.exe', ['-v', 'error', '-i', join(directory, 'sample.jpg'), '-vf', 'scale=320:320', '-pix_fmt', 'rgba', '-f', 'rawvideo', samplePath]);
  const sample = new Uint8Array(await readFile(samplePath));
  const face = await models.inspect(sample, 320, 320);
  let camera = 'no working camera';
  const listed = await run('ffmpeg.exe', ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy']).catch(error => error.message);
  const devices = [...listed.matchAll(/"([^"]+)" \(video\)/g)].map(match => match[1]);
  for (const device of devices) {
    try {
      const capture = join(directory, 'camera.rgba');
      await run('ffmpeg.exe', ['-v', 'error', '-f', 'dshow', '-video_size', '640x480', '-i', `video=${device}`, '-t', '2', '-vf', 'fps=1', '-frames:v', '2', '-pix_fmt', 'rgba', '-f', 'rawvideo', capture]);
      const frames = new Uint8Array(await readFile(capture));
      const frameBytes = 640 * 480 * 4;
      if (frames.length < frameBytes * 2) continue;
      const firstFrame = frames.subarray(0, frameBytes);
      const secondFrame = frames.subarray(frameBytes, frameBytes * 2);
      let identical = true;
      for (let index = 0; index < frameBytes; index += 64) if (firstFrame[index] !== secondFrame[index]) { identical = false; break; }
      const first = await models.inspect(firstFrame, 640, 480);
      const second = await models.inspect(secondFrame, 640, 480);
      const same = first.embedding && second.embedding ? cosine(first.embedding, second.embedding) : null;
      const different = first.embedding && face.embedding ? cosine(first.embedding, face.embedding) : null;
      camera = `device=${device}; identical=${identical}; faces=${first.faces},${second.faces}; scores=${first.score},${second.score}; boxes=${Math.round(first.box ?? 0)},${Math.round(second.box ?? 0)}; same-person=${same}; sample-versus-camera=${different}`;
      break;
    } catch (error) {
      camera = `device=${device}; unavailable=${error.message.split('\n').at(-1)}`;
    }
  }
  console.log(JSON.stringify({ blank: blank.faces, sampleFaces: face.faces, sampleLength: face.embedding?.length ?? 0, camera }));
} finally {
  await models.close();
  await rm(directory, { recursive: true, force: true });
}
