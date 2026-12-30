/**
 * Rocket League's own player camera ("car cam" and "ball cam", with the game's blend between them), ported from the
 * decompiled game's UnrealScript (`CameraState_Car_TA`, `CameraState_BallCam_TA`, `CameraStateBlender_X`, `Camera_TA`)
 * and its tuned `Archetypes.Camera` values, as written down in the community's notes (auoie/carball
 * `notes/camera.md` / `carballCamera.ts`; Mont4ra/RocketLeagueMinecraft's `camera.rs`):
 *
 * - **Focus**: `Height` above the car; in ball cam straight up with no lag (and raised a little the higher the ball
 *   is). The camera sits `Distance` from the focus along the view direction, `Angle` degrees down.
 * - **Ball cam**: turns toward the ball at a fixed 8.59 rad/s smoother. Its pitch stays at `Angle` while the ball is
 *   within 4000 rotator units (~22°) of level, eases in over the next 4000 and then takes 80% of the ball's pitch.
 *   No roll.
 * - **Car cam**: on the ground looks along the car's forward projected on the ground, `Angle` down, smoothed fast on
 *   floors and slowly on walls, with a tenth of the car's roll; in the air it drags behind the car's travel and the
 *   car's flips and spins don't turn it. Focus offset along the car's up on the ground, world up in the air, blended
 *   at 2/s and 4/s.
 * - **Distance**: pulled back while moving away from the view, less with more Stiffness. **FOV**: +5° with speed,
 *   +10° while supersonic.
 * - **Ball cam toggle**: the old view is blended out over `lerp(0.5, 0, Transition Speed - 1)` seconds, its offset
 *   fading as (remaining / blend time)², while the new state starts fresh.
 * - **ClipToField**: the camera never goes below 10 uu above the floor.
 *
 * The maths is done in Rocket League's units and frame (uu, x forward, y right, z up) like the source; `GameChase`
 * converts to and from the scene (metres, y up) at its edges. Swivel (manual right stick) isn't recorded by replays.
 * Not ported: proximity distance (off by default), bouncy chassis, demolished/prespawn cameras, camera shakes.
 */
import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three"
import { GOAL, HEIGHT, outline } from "../physics/arena-mesh"
import { DOUBLE_JUMPING, DODGING, JUMPING, type CameraSettings } from "../replay/model"

const RAD_TO_UNITS = 32768 / Math.PI
const UNITS_TO_RAD = Math.PI / 32768
/** Degrees to rotator units as `CameraState_Car_TA.UpdateViewOffset` has it. */
const DEGREES_TO_UNITS = 182.044
/** `Car.MaxLinearSpeed` (uu/s). */
const CAR_MAX_SPEED = 2300
/** How far a car's centre may be from a surface and still count as resting on it (uu; it rests 17 uu off). */
const CONTACT_DISTANCE = 32
/** The ceiling ramp's radius (uu), as in physics/arena-mesh.ts. */
const TOP = 508

/** `Archetypes.Camera.CameraState_Car` (shared by the ball cam). */
const CAR = {
  interpToAirRate: 4,
  interpToGroundRate: 2,
  focusInterpRate: 6.32,
  focusInterpMaxDistance: 100,
  focusOffsetInterpRate: 2.03,
  distanceInterpRate: 4.14,
  groundRotationInterpRate: 13.39,
  groundRotationInterpRateWall: 2.03,
  airVelocityInfluence: 35,
  airVelocityInfluenceMaxSpeed: 10,
  distanceSpeedScale: 0.05,
  distanceOffsetMin: -50,
  maxSpeedFov: 5,
  fovInterpSpeed: 25,
  supersonicFov: 10,
  supersonicFovInterpSpeed: 40,
  rollScale: 0.1,
  groundNormalInterpRate: 10.46,
  stiffnessRotationScale: 3.427,
  groundPitchBlend: 48000,
} as const

/** `Archetypes.Camera.CameraState_Ballcam`. */
const BALL = { rotationRate: 8.59, pitchScale: 0.8, pitchFocusZFactor: 0.005, pitchExtentMin: 4000, pitchExtentMax: 8000 } as const

/** `Camera_TA.GroundClampZOffset`: the game keeps the camera 10 uu above the field floor. */
const GROUND_CLAMP_Z_OFFSET = 10

/** Settings as the camera uses them (degrees, uu), clamped to the game's slider ranges. */
export interface CamSettings {
  fov: number
  height: number
  angle: number
  distance: number
  stiffness: number
  transition: number
}

const DEFAULT: CamSettings = { fov: 90, height: 100, angle: -3, distance: 270, stiffness: 0.5, transition: 1 }

export function clampSettings(s?: CameraSettings): CamSettings {
  if (!s) return DEFAULT
  const clamp = (v: number | undefined, fallback: number, lo: number, hi: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback
  return {
    fov: clamp(s.fov, DEFAULT.fov, 60, 110),
    height: clamp(s.height, DEFAULT.height, 40, 200),
    angle: clamp(s.angle, DEFAULT.angle, -15, 0),
    distance: clamp(s.distance, DEFAULT.distance, 100, 400),
    stiffness: clamp(s.stiffness, DEFAULT.stiffness, 0, 1),
    transition: clamp(s.transition, DEFAULT.transition, 1, 2),
  }
}

// --- Unreal rotators (rotator units: 65536 per turn; pitch up, yaw right, roll right) and vector maths ---

interface Rot {
  pitch: number
  yaw: number
  roll: number
}

const ZERO_ROT: Rot = { pitch: 0, yaw: 0, roll: 0 }
const makeRot = (pitch: number, yaw: number, roll: number): Rot => ({ pitch, yaw, roll })

/** `FRotator::NormalizeAxis`: wrap into (-32768, 32768]. */
function normalizeAxis(a: number) {
  let r = ((a % 65536) + 65536) % 65536
  if (r > 32768) r -= 65536
  return r
}

const normalizeRot = (r: Rot): Rot => ({ pitch: normalizeAxis(r.pitch), yaw: normalizeAxis(r.yaw), roll: normalizeAxis(r.roll) })
const addRot = (a: Rot, b: Rot): Rot => ({ pitch: a.pitch + b.pitch, yaw: a.yaw + b.yaw, roll: a.roll + b.roll })
const subRot = (a: Rot, b: Rot): Rot => ({ pitch: a.pitch - b.pitch, yaw: a.yaw - b.yaw, roll: a.roll - b.roll })
const scaleRot = (a: Rot, s: number): Rot => ({ pitch: a.pitch * s, yaw: a.yaw * s, roll: a.roll * s })

/** `Vector(Rotator)`: the forward direction (in the Unreal-like frame: x forward, y right, z up). */
function rotatorVector(r: Rot, out = new Vector3()) {
  const p = r.pitch * UNITS_TO_RAD
  const y = r.yaw * UNITS_TO_RAD
  const cp = Math.cos(p)
  return out.set(cp * Math.cos(y), cp * Math.sin(y), Math.sin(p))
}

/** `Rotator(Vector)`: yaw and pitch of a direction, no roll. */
function vectorRotator(x: number, y: number, z: number): Rot {
  return { pitch: Math.atan2(z, Math.hypot(x, y)) * RAD_TO_UNITS, yaw: Math.atan2(y, x) * RAD_TO_UNITS, roll: 0 }
}

/** `FRotationMatrix`: world directions of the rotator's forward, right and up axes. */
function rotatorAxes(r: Rot) {
  const sp = Math.sin(r.pitch * UNITS_TO_RAD)
  const cp = Math.cos(r.pitch * UNITS_TO_RAD)
  const sy = Math.sin(r.yaw * UNITS_TO_RAD)
  const cy = Math.cos(r.yaw * UNITS_TO_RAD)
  const sr = Math.sin(r.roll * UNITS_TO_RAD)
  const cr = Math.cos(r.roll * UNITS_TO_RAD)
  return {
    forward: new Vector3(cp * cy, cp * sy, sp),
    right: new Vector3(sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp),
    up: new Vector3(-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp),
  }
}

/** `FMatrix::Rotator()` on a car's own axes (something orthogonal, e.g. a quaternion's). */
function axesToRotator(forward: Vector3, right: Vector3, up: Vector3): Rot {
  const pitch = Math.atan2(forward.z, Math.hypot(forward.x, forward.y)) * RAD_TO_UNITS
  const yaw = Math.atan2(forward.y, forward.x) * RAD_TO_UNITS
  const noRollRight = rotatorAxes({ pitch, yaw, roll: 0 }).right
  const roll = Math.atan2(up.dot(noRollRight), right.dot(noRollRight)) * RAD_TO_UNITS
  return { pitch, yaw, roll }
}

/** `RLerp(A, B, Alpha, bShortestPath = true)`. */
const rlerp = (a: Rot, b: Rot, alpha: number): Rot => addRot(a, scaleRot(normalizeRot(subRot(b, a)), alpha))

/** `Object.GetSmoothInterpLerpValue`: 1 - e^(-rate * dt). */
const smoothAlpha = (rate: number, dt: number) => 1 - Math.exp(-rate * Math.max(0, dt))
const rSmoothInterpTo = (from: Rot, to: Rot, rate: number, dt: number) => rlerp(from, to, smoothAlpha(rate, dt))

/** One frame's view of the car and ball, already in the camera's Unreal-like frame and units (uu). */
interface Input {
  pos: Vector3
  vel: Vector3
  forward: Vector3
  up: Vector3
  right: Vector3
  onGround: boolean
  groundNormal: Vector3
  supersonic: boolean
  ball: Vector3
  settings: CamSettings
}

interface Pov {
  focus: Vector3
  rotation: Rot
  distance: number
  fov: number
  location: Vector3
}

const newPov = (): Pov => ({ focus: new Vector3(), rotation: { ...ZERO_ROT }, distance: 0, fov: 90, location: new Vector3() })
const copyPov = (p: Pov): Pov => ({ focus: p.focus.clone(), rotation: { ...p.rotation }, distance: p.distance, fov: p.fov, location: p.location.clone() })

/** `Camera_X.FinalizeOrientation`. */
function finalize(p: Pov) {
  p.rotation = normalizeRot(p.rotation)
  p.location.copy(rotatorVector(p.rotation)).multiplyScalar(-p.distance).add(p.focus)
}

/** `CameraState_Car_TA`'s InterpVector smoothing struct. */
class InterpVector {
  location = new Vector3()
  initialized = false
  maxDistance = 0
  constructor(readonly rate: number) {}

  reset() {
    this.initialized = false
  }

  update(value: Vector3, dt: number) {
    if (!this.initialized) {
      this.initialized = true
      this.location.copy(value)
      return
    }
    this.location.lerp(value, smoothAlpha(this.rate, dt))
    const delta = _delta.copy(value).sub(this.location)
    if (this.maxDistance > 0 && delta.lengthSq() > this.maxDistance * this.maxDistance) {
      this.location.copy(value).addScaledVector(delta, -this.maxDistance / delta.length())
    }
  }
}
const _delta = new Vector3()

interface ViewOffset {
  focusZ: number
  pitch: number
  distance: number
}

interface CamState {
  begin(input: Input): void
  update(dt: number, input: Input, pov: Pov): void
}

/** `CameraState_Demolished_TA`: above the wreck, 400 uu away at FOV 120, keeping the previous view direction. */
class DemolishedState implements CamState {
  private first = true

  begin() {
    this.first = true
  }

  update(_dt: number, input: Input, pov: Pov) {
    if (!this.first) return
    this.first = false
    pov.focus.copy(input.pos)
    pov.focus.z += input.settings.height
    pov.distance = 400
    pov.fov = 120
  }
}

/** `CameraState_Car_TA`, or `CameraState_BallCam_TA` when `ballCam`. */
class CarCamState implements CamState {
  private onGround = false
  private airGroundBlend = 0
  private readonly groundNormal = new Vector3(0, 0, 1)
  private firstExecution = true
  private viewOffset: ViewOffset = { focusZ: 0, pitch: 0, distance: 0 }
  private readonly focusInterp = new InterpVector(CAR.focusInterpRate)
  private readonly distanceInterp = new InterpVector(CAR.distanceInterpRate)
  private readonly focusOffsetInterp = new InterpVector(CAR.focusOffsetInterpRate)
  private interpGround: Rot = { ...ZERO_ROT }
  private interpWall: Rot = { ...ZERO_ROT }
  private groundTarget: Rot | null = null
  private ballTarget: Rot | null = null

  constructor(readonly ballCam: boolean) {}

  /** `CameraState_Car_TA.BeginCameraState` (the state starts fresh, no smoothing from the old one). */
  begin(input: Input) {
    this.updateViewOffset(input.settings)
    this.onGround = input.onGround
    this.airGroundBlend = this.onGround ? 1 : 0
    this.groundNormal.copy(input.groundNormal)
    this.firstExecution = true
    this.focusInterp.reset()
    this.distanceInterp.reset()
    this.focusOffsetInterp.reset()
    this.groundTarget = null
    this.ballTarget = null
  }

  private updateViewOffset(s: CamSettings) {
    this.viewOffset = { focusZ: s.height, pitch: Math.trunc(s.angle * DEGREES_TO_UNITS), distance: s.distance }
  }

  /** `CameraState_Car_TA.UpdateValidPOV`. */
  update(dt: number, input: Input, pov: Pov) {
    const settings = input.settings
    this.updateViewOffset(settings)
    this.updateAirGroundBlend(dt, input)
    this.updateFocusWorldOffset(dt, input)
    this.updateFocus(dt, input, pov)
    this.updateAirAndGroundCamera(dt, input, pov)
    this.updateDistance(dt, input, pov)
    this.updateFov(dt, input, pov)
    if (!this.ballCam) this.updateRotationModifiers(input, pov)
    this.firstExecution = false
  }

  private updateAirGroundBlend(dt: number, input: Input) {
    if (this.onGround !== input.onGround) {
      this.onGround = input.onGround
      if (this.onGround) this.groundNormal.copy(input.groundNormal)
    }
    this.airGroundBlend += this.onGround ? CAR.interpToGroundRate * dt : -CAR.interpToAirRate * dt
    this.airGroundBlend = Math.min(1, Math.max(0, this.airGroundBlend))
  }

  private updateFocusWorldOffset(dt: number, input: Input) {
    if (this.ballCam) {
      // Ball cam: straight up in world space, with no smoothing.
      this.focusOffsetInterp.location.set(0, 0, this.viewOffset.focusZ)
      return
    }
    // On the ground the focus sits `height` above the car along the car's own up axis; in the air, world up.
    const offset = _offset.copy(this.airGroundBlend >= 1 ? input.up : WORLD_UP).multiplyScalar(this.viewOffset.focusZ)
    this.focusOffsetInterp.maxDistance = 0
    this.focusOffsetInterp.update(offset, dt)
  }

  private updateFocus(dt: number, input: Input, pov: Pov) {
    // Ball cam: the focus may not lag behind the car at all.
    this.focusInterp.maxDistance = this.ballCam ? 0.001 : CAR.focusInterpMaxDistance
    const focus = _focus.copy(input.pos).add(this.focusOffsetInterp.location)
    this.focusInterp.update(focus, dt)
    // The lagged focus keeps only its sideways/vertical offset relative to the view, at the real focus's depth.
    const forward = rotatorVector(pov.rotation, _forward)
    const location = pov.location
    const offset = _offset.copy(this.focusInterp.location).sub(location)
    offset.addScaledVector(forward, -forward.dot(offset))
    offset.addScaledVector(forward, forward.dot(_delta.copy(focus).sub(location)))
    pov.focus.copy(location).add(offset).lerp(focus, input.settings.stiffness)
  }

  private updateAirAndGroundCamera(dt: number, input: Input, pov: Pov) {
    if (this.ballCam) {
      this.groundTarget = null
      this.updateBallCamRotation(dt, input, pov)
      return
    }
    this.ballTarget = null
    if (this.airGroundBlend <= 0) this.groundTarget = null
    if (this.airGroundBlend >= 1) {
      pov.rotation = this.groundRotation(dt, input, pov.rotation)
    } else if (this.airGroundBlend <= 0) {
      pov.rotation = this.airRotation(input, pov)
    } else {
      const ground = this.groundRotation(dt, input, pov.rotation)
      const air = this.airRotation(input, pov)
      pov.rotation = rlerp(air, ground, this.airGroundBlend)
    }
  }

  /** Look along the car's forward direction projected onto the (smoothed) ground plane. */
  private groundRotation(dt: number, input: Input, current: Rot): Rot {
    const g = this.groundNormal.lerp(input.groundNormal, smoothAlpha(CAR.groundNormalInterpRate, dt))
    if (g.lengthSq() > 1e-8) this.groundNormal.copy(g.normalize())
    const u = this.groundNormal
    const r = _r.copy(u).cross(input.forward)
    const f = _f.copy(r).cross(u)
    const carPitch = vectorRotator(f.x, f.y, f.z).pitch
    const pitchBlend = Math.min(Math.abs(carPitch) / CAR.groundPitchBlend, 1)
    const dir = _dir.copy(f).lerp(carPitch > 0 ? _negU.copy(u).negate() : u, pitchBlend)
    const newRot = vectorRotator(dir.x, dir.y, dir.z)
    newRot.pitch += Math.min(this.viewOffset.pitch, 16384 - newRot.pitch)
    this.groundTarget = newRot
    if (this.firstExecution) {
      this.interpGround = { ...newRot }
      this.interpWall = { ...newRot }
      return { ...newRot }
    }
    const s = input.settings.stiffness
    const rateScale = 1 + (CAR.stiffnessRotationScale - 1) * s
    const ground = s < 1 ? rSmoothInterpTo(current, newRot, CAR.groundRotationInterpRate * rateScale, dt) : { ...newRot }
    const wall = rSmoothInterpTo(current, newRot, CAR.groundRotationInterpRateWall * rateScale, dt)
    this.interpGround = ground
    this.interpWall = wall
    return rlerp(ground, wall, 1 - Math.abs(u.z))
  }

  /** In the air the camera turns to look at the focus from where it is, dragging behind the car. */
  private airRotation(input: Input, pov: Pov): Rot {
    if (this.firstExecution) {
      const toVelocity = vectorRotator(input.vel.x, input.vel.y, input.vel.z)
      const heading = axesToRotator(input.forward, input.right, input.up)
      const yaw = rlerp(heading, toVelocity, Math.min(Math.hypot(input.vel.x, input.vel.y) / 500, 1)).yaw
      return makeRot(this.viewOffset.pitch, yaw, 0)
    }
    const speedScale = Math.min(input.vel.length() / CAR_MAX_SPEED, 1)
    const interpRate = CAR.airVelocityInfluence + (CAR.airVelocityInfluenceMaxSpeed - CAR.airVelocityInfluence) * speedScale
    // Toward the focus as seen from the camera's place (the view's direction from the last frame).
    const toward = _dir.copy(pov.focus).sub(pov.location)
    const target = vectorRotator(toward.x, toward.y, toward.z)
    // The game's share is of a fixed 1/60 here, not DeltaTime.
    const share = Math.min(interpRate * (1 / 60), 1)
    const next = rlerp(pov.rotation, target, share)
    // ScalePitch: flatten the pitch while the car comes towards the camera.
    const speed2d = Math.hypot(input.vel.x, input.vel.y) / CAR_MAX_SPEED
    if (input.vel.dot(rotatorVector(next, _forward)) < 0) next.pitch *= Math.max(0, 1 - speed2d)
    return next
  }

  /** `CameraState_BallCam_TA.UpdateAirAndGroundCamera`. */
  private updateBallCamRotation(dt: number, input: Input, pov: Pov) {
    let toBall = _toBall.copy(input.ball).sub(pov.focus)
    let rot = vectorRotator(toBall.x, toBall.y, toBall.z)
    // The focus rises a hair with the ball's elevation.
    pov.focus.z += Math.abs(rot.pitch) * BALL.pitchFocusZFactor
    toBall.copy(input.ball).sub(pov.focus)
    rot = vectorRotator(toBall.x, toBall.y, toBall.z)
    const strength = Math.min(1, Math.max(0, (Math.abs(rot.pitch) - BALL.pitchExtentMin) / (BALL.pitchExtentMax - BALL.pitchExtentMin)))
    const target = makeRot(this.viewOffset.pitch + (rot.pitch - this.viewOffset.pitch) * (BALL.pitchScale * strength), rot.yaw, 0)
    this.ballTarget = target
    if (this.firstExecution) {
      pov.rotation = target
      return
    }
    pov.rotation = rSmoothInterpTo(pov.rotation, target, BALL.rotationRate, dt)
  }

  private updateDistance(dt: number, input: Input, pov: Pov) {
    const viewDir = rotatorVector(pov.rotation, _forward)
    const newDistance =
      this.viewOffset.distance + Math.max(input.vel.dot(viewDir) * CAR.distanceSpeedScale * (1 - input.settings.stiffness), CAR.distanceOffsetMin)
    _offset.set(newDistance, 0, 0)
    this.distanceInterp.maxDistance = 0
    this.distanceInterp.update(_offset, dt)
    pov.distance = this.distanceInterp.location.x
  }

  private updateFov(dt: number, input: Input, pov: Pov) {
    const s = input.settings
    const [newFov, interpSpeed] = input.supersonic
      ? [s.fov + CAR.supersonicFov, CAR.supersonicFovInterpSpeed]
      : [s.fov + CAR.maxSpeedFov * Math.min(input.vel.length() / CAR_MAX_SPEED, 1), CAR.fovInterpSpeed]
    if (this.firstExecution) {
      pov.fov = newFov
      return
    }
    const maxDelta = interpSpeed * dt
    pov.fov += Math.min(maxDelta, Math.max(-maxDelta, newFov - pov.fov))
  }

  /** Car cam only: a tenth of the car's roll while grounded. */
  private updateRotationModifiers(input: Input, pov: Pov) {
    if (this.airGroundBlend > 0) {
      const rightRot = vectorRotator(input.right.x, input.right.y, input.right.z)
      const roll = Math.trunc(rightRot.pitch * -CAR.rollScale * this.airGroundBlend)
      pov.rotation = makeRot(pov.rotation.pitch, pov.rotation.yaw, roll)
    }
  }
}

const WORLD_UP = new Vector3(0, 0, 1)
const _offset = new Vector3()
const _focus = new Vector3()
const _forward = new Vector3()
const _r = new Vector3()
const _f = new Vector3()
const _dir = new Vector3()
const _negU = new Vector3()
const _toBall = new Vector3()

interface PovDelta {
  focus: Vector3
  rotation: Rot
  distance: number
  fov: number
}

const emptyDelta = (): PovDelta => ({ focus: new Vector3(), rotation: { ...ZERO_ROT }, distance: 0, fov: 0 })

/** `CameraStateBlender_X`: blends a camera switch by fading out the offset between the two views. */
class Blender {
  state: CamState | null = null
  private from: CamState | null = null
  private remaining = 0
  private blendTime = 0
  private started = false
  private snapshot: PovDelta = emptyDelta()
  private delta: PovDelta = emptyDelta()

  reset() {
    this.state = null
    this.clearTransition()
    this.delta = emptyDelta()
    this.snapshot = emptyDelta()
  }

  private clearTransition() {
    this.from = null
    this.remaining = 0
    this.started = false
  }

  /** `TransitionToState`: blends over `blendTime` (the states' blend params: blendTimeBetween). */
  transitionTo(next: CamState, input: Input, blendTime: number) {
    if (next === this.state) return
    this.clearTransition()
    if (this.state) {
      this.blendTime = blendTime
      if (this.blendTime > 0) {
        this.from = this.state
        this.remaining = this.blendTime
      } else {
        this.delta = emptyDelta()
        next.begin(input)
      }
    } else {
      this.delta = emptyDelta()
      next.begin(input)
    }
    this.state = next
  }

  tick(dt: number, input: Input) {
    if (this.remaining <= 0) return
    this.remaining -= dt
    if (this.remaining <= 0) {
      if (!this.started) this.state?.begin(input)
      this.clearTransition()
      this.delta = emptyDelta()
    }
  }

  update(dt: number, input: Input, pov: Pov) {
    if (this.remaining > 0) this.blendState(dt, input, pov)
    else this.state?.update(dt, input, pov)
  }

  /** Adds the fading offset to the displayed view only. */
  postProcess(view: Pov) {
    if (this.remaining <= 0) return
    view.focus.add(this.delta.focus)
    view.rotation = addRot(view.rotation, this.delta.rotation)
    view.distance += this.delta.distance
    view.fov += this.delta.fov
  }

  private blendState(dt: number, input: Input, pov: Pov) {
    if (!this.started) {
      this.started = true
      const snapshot = copyPov(pov)
      this.from?.update(dt, input, snapshot)
      // The live game keeps the outgoing view's rotation from the previous frame.
      snapshot.rotation = { ...pov.rotation }
      this.state?.begin(input)
      this.from = null
      this.state?.update(dt, input, pov)
      this.snapshot = {
        focus: snapshot.focus.clone().sub(pov.focus).add(this.delta.focus),
        rotation: normalizeRot(addRot(normalizeRot(subRot(snapshot.rotation, pov.rotation)), this.delta.rotation)),
        distance: snapshot.distance - pov.distance + this.delta.distance,
        fov: snapshot.fov - pov.fov + this.delta.fov,
      }
      this.delta = emptyDelta()
    } else {
      this.state?.update(dt, input, pov)
    }
    // `CameraUtils_X.GetBlendPercent`: VTBlend_EaseIn with BlendExp 2, the offset fades as (remaining / blend time)².
    const blendPct = (this.remaining / this.blendTime) ** 2
    this.delta = {
      focus: this.snapshot.focus.clone().multiplyScalar(blendPct),
      rotation: scaleRot(this.snapshot.rotation, blendPct),
      distance: this.snapshot.distance * blendPct,
      fov: this.snapshot.fov * blendPct,
    }
  }
}

/** What the game camera needs from the scene, in scene space (metres, y up). */
export interface GameInput {
  settings?: CameraSettings
  ballCam: boolean
  car: Vector3
  rotation: Quaternion
  velocity: Vector3
  ball: Vector3
  onGround: boolean
  groundNormal: Vector3
  supersonic: boolean
  shot?: number
  time?: number
  seek?: number
  /** The followed car is wrecked (demolished): the game's demolished camera looks at the wreck. */
  demolished?: boolean
}

const _carPos = new Vector3()
const _carVel = new Vector3()
const _ballPos = new Vector3()
const _fwd = new Vector3()
const _up = new Vector3()
const _right = new Vector3()
const _normal = new Vector3()
const _rightScene = new Vector3()
const _upScene = new Vector3()
const _forwardScene = new Vector3()
const _negForwardScene = new Vector3()
const _basis = new Matrix4()

/** Scene vector (x, y up, z) to the camera maths' Unreal-like frame (x forward, y right, z up), scaled when it's a place. */
const toUnrealDir = (v: Vector3, out: Vector3) => out.set(v.x, v.z, v.y)
const toUnrealPos = (v: Vector3, out: Vector3) => out.set(v.x * 100, v.z * 100, v.y * 100)
const fromUnrealPos = (v: Vector3, out: Vector3) => out.set(v.x * 0.01, v.z * 0.01, v.y * 0.01)

/**
 * The game's player camera: keeps the state of both views and the blend between them, across frames, for one
 * followed car at a time (`shot`). A new shot, a seek, a teleport or a jump in time starts over as the game's
 * camera does when the view is reset.
 */
export class GameChase {
  private readonly carCam = new CarCamState(false)
  private readonly ballCam = new CarCamState(true)
  private readonly demolished = new DemolishedState()
  private readonly blender = new Blender()
  private readonly pov: Pov = newPov()
  private last?: { shot?: number; time?: number; seek?: number; ballCam: boolean; car: Vector3 }

  reset() {
    this.blender.reset()
    this.pov.focus.set(0, 0, 0)
    this.pov.rotation = { ...ZERO_ROT }
    this.pov.distance = 0
    this.pov.fov = 90
    this.pov.location.set(0, 0, 0)
    this.last = undefined
  }

  private input(target: GameInput, settings: CamSettings): Input {
    toUnrealPos(target.car, _carPos)
    toUnrealPos(target.velocity, _carVel)
    toUnrealPos(target.ball, _ballPos)
    _fwd.set(1, 0, 0).applyQuaternion(target.rotation)
    _up.set(0, 1, 0).applyQuaternion(target.rotation)
    _right.set(0, 0, 1).applyQuaternion(target.rotation)
    return {
      pos: _carPos,
      vel: _carVel,
      forward: toUnrealDir(_fwd, new Vector3()),
      up: toUnrealDir(_up, new Vector3()),
      right: toUnrealDir(_right, new Vector3()),
      groundNormal: toUnrealDir(target.groundNormal, _normal).clone(),
      onGround: target.onGround,
      supersonic: target.supersonic,
      ball: _ballPos,
      settings,
    }
  }

  /**
   * Places `camera` for this frame and returns the view's horizontal FOV (degrees; the game widens it with speed).
   * `delta` is the frame's real seconds, used when the target doesn't carry the scene time.
   */
  place(camera: PerspectiveCamera, target: GameInput, delta: number): number {
    const settings = clampSettings(target.settings)
    const dt = target.time !== undefined && this.last?.time !== undefined ? target.time - this.last.time : delta
    const moved = this.last ? this.last.car.distanceTo(target.car) : 0
    const cut =
      !this.last || this.last.shot !== target.shot || this.last.seek !== target.seek || moved > 6 || dt < 0 || dt > 0.25
    if (cut) this.blender.reset()
    if (!this.last) this.last = { shot: target.shot, time: target.time, seek: target.seek, ballCam: target.ballCam, car: new Vector3() }
    this.last.shot = target.shot
    this.last.time = target.time
    this.last.seek = target.seek
    this.last.ballCam = target.ballCam
    this.last.car.copy(target.car)

    const input = this.input(target, settings)
    const step = cut ? 0 : Math.max(0, dt)
    const wanted: CamState = target.demolished ? this.demolished : target.ballCam ? this.ballCam : this.carCam
    if (cut && wanted === this.demolished && !this.blender.state) {
      // Seeking straight into a demolition: the wreck view keeps the view direction the normal camera would have.
      const base = target.ballCam ? this.ballCam : this.carCam
      base.begin(input)
      base.update(0, input, this.pov)
    }
    if (this.blender.state !== wanted) {
      // Into the demolished view 0.25 s; out of it a cut; between the car and ball cams
      // lerp(0.5, 0, clamp(TransitionSpeed - 1, 0, 1)): 0.5 s at 1.0, none at 2.0.
      const blendTime =
        wanted === this.demolished ? 0.25 : this.blender.state === this.demolished ? 0 : 0.5 * (1 - Math.min(1, Math.max(0, settings.transition - 1)))
      this.blender.transitionTo(wanted, input, blendTime)
    }
    this.blender.tick(step, input)
    this.blender.update(step, input, this.pov)
    finalize(this.pov)

    const view = copyPov(this.pov)
    this.blender.postProcess(view)
    finalize(view)
    // ClipToField: never below 10 uu above the floor.
    view.location.z = Math.max(view.location.z, GROUND_CLAMP_Z_OFFSET)

    fromUnrealPos(view.location, camera.position)
    const axes = rotatorAxes(view.rotation)
    toUnrealDir(axes.right, _rightScene)
    toUnrealDir(axes.up, _upScene)
    toUnrealDir(axes.forward, _forwardScene)
    _negForwardScene.copy(_forwardScene).negate()
    _basis.makeBasis(_rightScene, _upScene, _negForwardScene)
    camera.quaternion.setFromRotationMatrix(_basis)
    camera.updateMatrixWorld()
    return view.fov
  }
}

/** The arena's outline as segments (x, y at floor level, inward normal and floor-ramp radius), in uu, from physics/arena-mesh. */
interface Segment {
  ax: number; ay: number; bx: number; by: number
  anx: number; any: number; bnx: number; bny: number
  aramp: number; bramp: number
  mouth: boolean
}
let segments: Segment[] | undefined
function arenaSegments(): Segment[] {
  if (segments) return segments
  const loop = outline().loop
  segments = loop.map((a, i) => {
    const b = loop[(i + 1) % loop.length]
    return {
      ax: a.x, ay: a.y, bx: b.x, by: b.y,
      anx: a.nx, any: a.ny, bnx: b.nx, bny: b.ny,
      aramp: a.ramp, bramp: b.ramp,
      mouth: Boolean(a.mouth && b.mouth),
    }
  })
  segments = segments.filter((s) => Math.hypot(s.bx - s.ax, s.by - s.ay) >= 1)
  return segments
}

/** Distance to the walls' outline: horizontal distance inward, inward normal and floor-ramp radius, in uu. */
function wallOutline(x: number, y: number, out: { h: number; nx: number; ny: number; ramp: number; mouth: boolean }) {
  let best = Infinity
  for (const s of arenaSegments()) {
    const dx = s.bx - s.ax, dy = s.by - s.ay
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy)))
    const px = s.ax + dx * t, py = s.ay + dy * t
    const d2 = (x - px) * (x - px) + (y - py) * (y - py)
    if (d2 >= best) continue
    best = d2
    let nx = s.anx + (s.bnx - s.anx) * t, ny = s.any + (s.bny - s.any) * t
    const len = Math.hypot(nx, ny) || 1
    nx /= len; ny /= len
    // Signed: positive inside the arena.
    const signed = Math.sqrt(d2) * ((x - px) * nx + (y - py) * ny >= 0 ? 1 : -1)
    out.h = signed
    out.nx = nx
    out.ny = ny
    out.ramp = s.aramp + (s.bramp - s.aramp) * t
    out.mouth = s.mouth
  }
  return best
}

const _wall = { h: 0, nx: 0, ny: 0, ramp: 0, mouth: false }
const _nU = new Vector3(0, 0, 1)

/**
 * The nearest drivable surface to a point inside the arena (Unreal units, x/y horizontal, z up): its distance into
 * the air and its normal (pointing into the arena), from the arena's floor, walls, ceiling and curved ramps (the
 * profile physics/arena-mesh.ts builds the collision from). Negative when the point is behind a surface.
 */
function arenaSurface(x: number, y: number, z: number, normal: Vector3): number {
  const ax = Math.abs(x), ay = Math.abs(y)
  let best = Infinity
  const consider = (d: number, nx: number, ny: number, nz: number) => {
    if (d < best) {
      best = d
      normal.set(nx, ny, nz)
    }
  }
  // Inside a goal box: its floor, roof, side walls and back.
  if (ay > 5120 && ax <= GOAL.halfWidth && z <= GOAL.height) {
    consider(z, 0, 0, 1)
    consider(GOAL.height - z, 0, 0, -1)
    consider(GOAL.halfWidth - ax, -Math.sign(x), 0, 0)
    consider(5120 + GOAL.depth - ay, 0, -Math.sign(y), 0)
    return best
  }
  wallOutline(x, y, _wall)
  const h = _wall.h
  const R = _wall.mouth ? 0 : _wall.ramp
  const inwardX = _wall.nx, inwardY = _wall.ny
  // Floor, and the floor ramp where it meets the wall (a cove of radius R around (R, R) from the corner, air inside).
  if (h >= R) consider(z, 0, 0, 1)
  else if (z <= R) {
    const circle = Math.hypot(h - R, z - R)
    const k = circle > 1e-6 ? 1 / circle : 0
    consider(R - circle, inwardX * (R - h) * k, inwardY * (R - h) * k, (R - z) * k)
  }
  // Wall between the ramps.
  const D = HEIGHT - z
  if (z >= R && D >= TOP && !_wall.mouth) consider(h, inwardX, inwardY, 0)
  // Ceiling flat, and its ramp down to the wall.
  if (h >= TOP) consider(D, 0, 0, -1)
  if (h <= TOP && D <= TOP) {
    const circle = Math.hypot(h - TOP, D - TOP)
    const k = circle > 1e-6 ? 1 / circle : 0
    consider(TOP - circle, inwardX * (TOP - h) * k, inwardY * (TOP - h) * k, (D - TOP) * k)
  }
  return best
}

/**
 * Whether the car's wheels are on a surface at this frame, writing that surface's normal (scene space) into
 * `normal`. The replay doesn't record wheel contacts, so it is read from the car's pose against the arena's surfaces:
 * resting on one, the car's centre sits 17 uu from it with its up along the surface's normal; jump/dodge flags rule
 * out in-air contacts.
 */
export function groundContact(pos: Vector3, rotation: Quaternion, flags: number, normal: Vector3): boolean {
  if (flags & (JUMPING | DOUBLE_JUMPING | DODGING)) return false
  const distance = arenaSurface(pos.x * 100, pos.z * 100, pos.y * 100, _nU)
  if (distance < 0 || distance > CONTACT_DISTANCE) return false
  _up.set(0, 1, 0).applyQuaternion(rotation)
  // Car up in the camera's Unreal-like frame: (x, z, y) of the scene vector.
  if (_nU.x * _up.x + _nU.y * _up.z + _nU.z * _up.y <= 0.7) return false
  normal.set(_nU.x, _nU.z, _nU.y)
  return true
}

// --- Ball surface indicators (game-style landing/impact ring) ---

const _ballWall = { h: 0, nx: 0, ny: 0, ramp: 0, mouth: false }

/**
 * The arena surface directly below a point (floor, floor ramps or goal floor): writes the point on the surface and
 * its normal (scene space) and returns true, or false when the point isn't over the arena.
 */
export function underBall(point: Vector3, out: Vector3, normal: Vector3): boolean {
  const x = point.x * 100, y = point.z * 100
  if (Math.abs(y) > 5120) {
    if (Math.abs(x) <= GOAL.halfWidth && Math.abs(y) <= 5120 + GOAL.depth) {
      out.set(point.x, 0, point.z)
      normal.set(0, 1, 0)
      return true
    }
    return false
  }
  wallOutline(x, y, _ballWall)
  const h = _ballWall.h
  if (h < 0) return false
  const R = _ballWall.mouth ? 0 : _ballWall.ramp
  if (h < R && R > 0) {
    const z = R - Math.sqrt(Math.max(0, R * R - (R - h) * (R - h)))
    const nh = (R - h) / R
    out.set(point.x, z * 0.01, point.z)
    normal.set(_ballWall.nx * nh, (R - z) / R, _ballWall.ny * nh)
  } else {
    out.set(point.x, 0, point.z)
    normal.set(0, 1, 0)
  }
  return true
}

const BALL_RADIUS_UU = 91.25
const GRAVITY_UU = 650
const _impactNormal = new Vector3()

/**
 * Where the ball would next meet the arena (floor, walls, ramps, ceiling, goal) following its current velocity under
 * gravity, within `maxSeconds`: writes the surface point and its normal (scene space) and returns the seconds until
 * impact, or undefined. Uses the same arena profile as `arenaSurface`.
 */
export function predictBallImpact(pos: Vector3, vel: Vector3, out: Vector3, normal: Vector3, maxSeconds = 2.5): number | undefined {
  let px = pos.x * 100, py = pos.z * 100, pz = pos.y * 100
  let vx = vel.x * 100, vy = vel.z * 100, vz = vel.y * 100
  const dt = 1 / 180
  const steps = Math.ceil(maxSeconds / dt)
  for (let i = 1; i <= steps; i++) {
    vz -= GRAVITY_UU * dt
    px += vx * dt
    py += vy * dt
    pz += vz * dt
    const d = arenaSurface(px, py, pz, _impactNormal)
    const n = _impactNormal
    const toward = vx * n.x + vy * n.y + vz * n.z
    if (d <= BALL_RADIUS_UU && toward < -80) {
      // Nearest surface point below the ball's centre along the normal.
      out.set((px - n.x * d) * 0.01, (pz - n.z * d) * 0.01, (py - n.y * d) * 0.01)
      normal.set(n.x, n.z, n.y)
      return i * dt
    }
    // Resting/rolling contact (a ball on the floor or a ramp): sit on the surface instead of hitting it.
    if (d < BALL_RADIUS_UU) {
      const push = BALL_RADIUS_UU - d
      px += n.x * push
      py += n.y * push
      pz += n.z * push
      if (toward < 0) {
        vx -= n.x * toward
        vy -= n.y * toward
        vz -= n.z * toward
      }
    }
  }
  return undefined
}
