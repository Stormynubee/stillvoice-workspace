// Deterministic landmark fixture served in place of MediaPipe in the Affect UI test only.
const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
points[10] = { x: 0.5, y: 0.28, z: 0 }
points[152] = { x: 0.5, y: 0.72, z: 0 }
points[234] = { x: 0.32, y: 0.5, z: 0 }
points[454] = { x: 0.68, y: 0.5, z: 0 }

export const FilesetResolver = { forVisionTasks: async () => ({}) }
export const FaceLandmarker = {
  FACE_LANDMARKS_TESSELATION: [[10, 234], [234, 152], [152, 454], [454, 10]],
  async createFromOptions() {
    return {
      detectForVideo() {
        return globalThis.affectFixture.face
          ? { faceLandmarks: [points], faceBlendshapes: [{ categories: [] }] }
          : { faceLandmarks: [] }
      },
      close() {},
    }
  },
}
export const HandLandmarker = FaceLandmarker
