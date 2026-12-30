import { MathUtils, Vector3, type PerspectiveCamera, type Quaternion } from "three"
import { UU, type CameraSettings } from "../replay/model"

export const BALL_CAM_PITCH = [-0.35, 1.0] as const
const MOTION = {
  game: { pitch: BALL_CAM_PITCH, turn: 7.5 },
  director: { pitch: [-0.3, 0.6] as const, turn: 2.2 },
}

export interface Target {
  settings?: CameraSettings
  ballCam: boolean
  shot?: number
  /** Scene time in seconds. The board has no clock and uses the render interval. */
  time?: number
  seek?: number
  /** The game's own camera (player views) also reads the followed car's velocity (m/s, scene space). */
  velocity?: Vector3
  onGround?: boolean
  groundNormal?: Vector3
  supersonic?: boolean
  /** The followed car is wrecked (demolished): the game's demolished view pulls back from the wreck. */
  demolished?: boolean
}

/** Smooth the orbit, keeping its centre on the car even when it crosses the shot at full speed. */
export class Chase {
  private last?: Target
  private previous = new Vector3()
  private ahead = new Vector3()
  private yaw = 0
  private pitch = 0
  private pullback = 0
  /** Seconds left in a ball cam on/off transition. */
  private switching = 0

  reset() {
    this.last = undefined
    this.switching = 0
  }

  place(camera: PerspectiveCamera, car: Vector3, rotation: Quaternion, ball: Vector3, target: Target,
    settings: CameraSettings, motion: keyof typeof MOTION, delta: number) {
    const { last, ahead } = this
    const { pitch, turn } = MOTION[motion]
    const dt = target.time !== undefined && last?.time !== undefined ? target.time - last.time : delta
    const moved = this.previous.distanceTo(car)
    const cut = !last || last.shot !== target.shot || last.seek !== target.seek || moved > 6 || dt < 0 || dt > 0.25
      || (dt === 0 && last.ballCam !== target.ballCam)
    this.previous.copy(car)
    this.last = target

    if (target.ballCam) ahead.subVectors(ball, car)
    else ahead.set(1, 0, 0).applyQuaternion(rotation)
    const flat = Math.hypot(ahead.x, ahead.z)
    const rise = target.ballCam ? MathUtils.clamp(Math.atan2(ahead.y, flat), pitch[0], pitch[1]) : 0
    // A ball directly overhead (or a vertical nose) has no reliable heading.
    let yaw = this.yaw
    if (flat > (target.ballCam ? 0.45 : 0.16)) yaw = Math.atan2(ahead.z, ahead.x)
    else if (cut) {
      ahead.set(1, 0, 0).applyQuaternion(rotation)
      yaw = Math.atan2(ahead.z, ahead.x)
    }

    const toggled = !cut && last !== undefined && last.ballCam !== target.ballCam
    const transitionSpeed = settings.transition ?? 1.5
    if (toggled) this.switching = 0.75 / Math.max(0.25, transitionSpeed)
    if (cut) {
      this.yaw = yaw
      this.pitch = rise
      this.pullback = 0
      this.switching = 0
    } else if (dt > 0) {
      // Signed shortest arc, including a full reversal. A lerp of opposite unit vectors stalls at 180°.
      const gap = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
      // How tightly the camera hangs on the car/ball (the game's Stiffness). Swivel only turns the camera by hand,
      // which a replay doesn't record, so it must not make ball cam lag. A ball-cam toggle adds the game's
      // Transition Speed for its crossover.
      let rate = target.ballCam ? 2.2 + 9 * MathUtils.clamp(settings.stiffness, 0, 1) : 4.5 + 5 * MathUtils.clamp(settings.stiffness, 0, 1)
      if (this.switching > 0) {
        rate *= 0.55 + 0.7 * transitionSpeed
        this.switching = Math.max(0, this.switching - dt)
      }
      const blend = 1 - Math.exp(-rate * dt)
      this.yaw += MathUtils.clamp(gap * blend, -turn * dt, turn * dt)
      this.pitch += (rise - this.pitch) * blend
      const speed = Math.min(1, moved / (23 * dt))
      this.pullback = MathUtils.damp(this.pullback, speed * (1 - settings.stiffness) * 0.35, 6, dt)
    }

    // Orbit on a sphere. At the floor stop lowering the eye, and allow just enough extra tilt
    // to see the high ball without pushing the car through the bottom of the picture.
    const distance = settings.distance * UU + this.pullback
    const height = settings.height * UU
    const radius = Math.hypot(distance, height)
    const elevation = Math.atan2(height, distance)
    const floor = Math.asin(MathUtils.clamp((0.3 - car.y) / radius, -1, 1))
    const arm = Math.max(floor, elevation - this.pitch)
    ahead.set(Math.cos(this.yaw), 0, Math.sin(this.yaw))
    camera.position.copy(car).addScaledVector(ahead, -radius * Math.cos(arm))
    camera.position.y += radius * Math.sin(arm)
    const angle = Math.min(this.pitch + MathUtils.degToRad(settings.angle), MathUtils.degToRad(camera.fov * 0.32) - arm)
    ahead.multiplyScalar(Math.cos(angle)).setY(Math.sin(angle)).add(camera.position)
    camera.lookAt(ahead)
    camera.updateMatrixWorld()
  }
}
