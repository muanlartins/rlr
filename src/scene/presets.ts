import type { CameraSettings } from "../replay/model"

export const BALL_MODEL = `${import.meta.env.BASE_URL}models/ball.glb`
/** Luan's camera, from his replays. */
export const CAMERA: CameraSettings = { fov: 110, height: 100, angle: -3, distance: 270, stiffness: 0.35, swivel: 4.7 }
