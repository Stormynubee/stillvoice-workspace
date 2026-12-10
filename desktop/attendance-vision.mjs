import { createRequire } from 'node:module';
import { join } from 'node:path';
import { decodeDetections, meanTemplate, resizeBgr, warpFace } from './attendance-geometry.mjs';

const require = createRequire(import.meta.url);
const TARGET = 640;

async function sessions(modelDir) {
  const ort = require('onnxruntime-node');
  ort.env.logSeverityLevel = 3;
  const options = { executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1 };
  const detector = await ort.InferenceSession.create(join(modelDir, 'face_detection_yunet_2023mar.onnx'), options);
  const recognizer = await ort.InferenceSession.create(join(modelDir, 'face_recognition_sface_2021dec.onnx'), options);
  return { ort, detector, recognizer };
}

export async function loadAttendanceModels(modelDir) {
  const loaded = await sessions(modelDir);
  return {
    async inspect(rgba, width, height) {
      const input = resizeBgr(rgba, width, height, TARGET);
      const feeds = {
        [loaded.detector.inputNames[0]]: new loaded.ort.Tensor('float32', input, [1, 3, TARGET, TARGET]),
      };
      const outputs = await loaded.detector.run(feeds);
      const decoded = decodeDetections(loaded.detector.outputNames.map(name => ({
        name, dims: outputs[name].dims, data: outputs[name].data,
      })), { width, height, target: TARGET });
      const usable = decoded.filter(face => face.width >= width * 0.12 && face.height >= height * 0.12);
      if (!decoded.length) return { faces: 0, reason: 'light', embedding: null };
      if (usable.length > 1) return { faces: usable.length, reason: 'many', embedding: null };
      if (!usable.length) return { faces: 0, reason: 'far', embedding: null };
      const face = usable[0];
      const aligned = warpFace(rgba, width, height, face.landmarks);
      if (!aligned) return { faces: 1, embedding: null, region: { x: face.x, y: face.y, width: face.width, height: face.height }, landmarks: face.landmarks };
      const recognized = await loaded.recognizer.run({
        [loaded.recognizer.inputNames[0]]: new loaded.ort.Tensor('float32', aligned, [1, 3, 112, 112]),
      });
      const values = recognized[loaded.recognizer.outputNames[0]].data;
      return {
        faces: 1, score: face.score, box: face.width, embedding: meanTemplate([values]),
        region: { x: face.x, y: face.y, width: face.width, height: face.height }, landmarks: face.landmarks,
      };
    },
    async close() {
      await Promise.all([loaded.detector.release?.(), loaded.recognizer.release?.()].filter(Boolean));
    },
  };
}
