import type { Vector3 } from "three"
import type { CameraSettings } from "../replay/model"

/** Pitch limits (rad) of the game's ball cam, used by "O segredo"/"Movimento" (`rotation/rig.tsx`). */
export const BALL_CAM_PITCH = [-0.35, 1.0] as const

export interface Target {
  settings?: CameraSettings
  ballCam: boolean
  shot?: number
  /** Scene time in seconds. The board has no clock and uses the render interval. */
  time?: number
  seek?: number
  /** The game's own camera reads the followed car's velocity (m/s, scene space). */
  velocity?: Vector3
  onGround?: boolean
  groundNormal?: Vector3
  supersonic?: boolean
  /** The followed car is wrecked (demolished): the game's demolished view pulls back from the wreck. */
  demolished?: boolean
}
