import { OrbitControls } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type ComponentRef } from "react"
import { MathUtils, Quaternion, Vector3, type PerspectiveCamera } from "three"
import type { Playback } from "../playback"
import { BALL_CAM, UU, type CameraSettings, type Replay } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { plan, shotAt, touches } from "./director"

export type View =
  /** The game's spectator Director: behind the car about to play the ball, cutting between players (the default). */
  | { kind: "director" }
  | { kind: "free" }
  | { kind: "overhead" }
  /** Straight down on the whole pitch, Blue's goal on the left, with every car's and the ball's trail: the rotations. */
  | { kind: "tactic" }
  /** Behind a player's car, with their own camera settings. Ball cam follows what they used unless forced. */
  | { kind: "player"; car: number; ballCam: "theirs" | "on" | "off" }

/** The game's default camera, for players whose replay doesn't carry theirs. */
const DEFAULT_CAMERA: CameraSettings = { fov: 110, height: 100, angle: -4, distance: 270, stiffness: 0.5, swivel: 5 }
/** The Director's own: a little further back and higher than a player's, a narrower view, so the play around the car shows. */
const DIRECTOR_CAMERA: CameraSettings = { fov: 100, height: 130, angle: -5, distance: 340, stiffness: 0.45, swivel: 4 }

const car = new Vector3()
const ball = new Vector3()
const rotation = new Quaternion()
const spin = new Quaternion()
const ahead = new Vector3()
const goal = new Vector3()
const look = new Vector3()
const up = new Vector3(0, 1, 0)
const at = new Vector3()
const lift = new Vector3()
/** How far ball cam's orbit tilts down (ball below the car) and up (ball above it), in radians. */
export const BALL_CAM_PITCH = [-0.35, 1.0] as const

/**
 * Where the followed car and the ball are, written into `car`, `rotation`
 * and `ball` each frame, and how that car's camera is set: its settings (the
 * game's default when missing) and whether ball cam is on. Nothing while the
 * car isn't on the pitch.
 */
export type Track = (car: Vector3, rotation: Quaternion, ball: Vector3) => { settings?: CameraSettings; ballCam: boolean; shot?: number } | undefined

/** Drives the camera for the chosen view. */
export function Cameras({ view, replay, playback, covered = 0 }: { view: View; replay: Replay; playback: Playback; covered?: number }) {
  if (view.kind === "free" || view.kind === "overhead") return <Orbit overhead={view.kind === "overhead"} />
  if (view.kind === "tactic") return <Tactic />
  if (view.kind === "director") return <Director replay={replay} playback={playback} covered={covered} />
  const player = replay.cars[view.car]
  const track: Track = (car, rotation, ball) => {
    const moment = momentAt(replay.times, playback.time)
    if (!poseAt(player, replay.times, moment, car, rotation)) return undefined
    poseAt(replay.ball, replay.times, moment, ball, spin)
    return { settings: player.camera, ballCam: view.ballCam === "theirs" ? (player.flags[moment.frame] & BALL_CAM) !== 0 : view.ballCam === "on" }
  }
  return <Follow track={track} covered={covered} />
}

/** The Director: its planned shots (`director.ts`), each behind its car with ball cam on; a new shot is a cut. */
function Director({ replay, playback, covered }: { replay: Replay; playback: Playback; covered: number }) {
  const shots = useMemo(() => plan(replay), [replay])
  // For checking from the console or a test: the cuts it planned.
  useEffect(() => void ((window as unknown as { __diretor?: unknown }).__diretor = { shots, touches: touches(replay), goals: replay.goals, cars: replay.cars.map((car) => car.name), replay }), [shots, replay])
  const track: Track = (car, rotation, ball) => {
    const shot = shotAt(shots, playback.time)
    if (!shot) return undefined
    const moment = momentAt(replay.times, playback.time)
    if (!poseAt(replay.cars[shot.car], replay.times, moment, car, rotation)) return undefined
    poseAt(replay.ball, replay.times, moment, ball, spin)
    return { settings: DIRECTOR_CAMERA, ballCam: true, shot: shot.start }
  }
  return <Follow track={track} covered={covered} motion="director" />
}

/**
 * The free camera (drag to orbit, scroll to zoom) or, `overhead`, the view
 * straight down. `still` stops dragging from moving it, for when the mouse
 * is busy drawing.
 */
export function Orbit({ overhead, still }: { overhead: boolean; still?: boolean }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)

  useEffect(() => {
    if (overhead) {
      camera.position.set(0, 140, 0.01)
      camera.fov = 45
    } else {
      camera.position.set(-58, 34, 0)
      camera.fov = 60
    }
    controls.current?.target.set(0, 0, 0)
    camera.updateProjectionMatrix()
  }, [overhead, camera])

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableRotate={!overhead && !still}
      enablePan={!still}
      target={[0, 0, 0]}
      maxDistance={300}
      minDistance={3}
    />
  )
}

/**
 * The tactical view: still, straight down, the pitch's length across the screen (Blue's goal on the left), high enough
 * for the whole pitch and its goals to fit whatever the picture's shape.
 */
export function Tactic() {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const aspect = useThree((state) => state.size.width / state.size.height)
  useEffect(() => {
    // Looking down -y with +z to the right of the screen: the camera's up is +x.
    camera.up.set(1, 0, 0)
    camera.fov = 40
    const half = Math.tan(MathUtils.degToRad(camera.fov / 2))
    // The pitch with its goals is about 121 m long (z) and 82 m wide (x), with a margin round it.
    const height = Math.max(46 / half, 64 / (half * aspect))
    camera.position.set(0, height, 0)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    // The other views take the sky as up.
    return () => void camera.up.set(0, 1, 0)
  }, [camera, aspect])
  return null
}

/**
 * How a following camera moves. `game` is the player's own camera, as the game's (quick to swing, ball cam's full tilt);
 * `director` is a broadcast's: the orbit turns at most `turn` rad/s, it tilts less with a high ball, and the camera
 * rides a damped spring instead of chasing the car, so a ball passing overhead or a bumpy frame doesn't shake it.
 */
const MOTION = {
  game: { pitch: BALL_CAM_PITCH, turn: Infinity, spring: 0 },
  director: { pitch: [-0.3, 0.6] as const, turn: 2.2, spring: 0.16 },
}

const springSpeed = new Vector3()

/**
 * Behind a car, with its player's camera settings, like the game. `covered` is how much of the picture's bottom the
 * controls hide (px): the picture's centre is moved up to the middle of what's left, so the car and the ball stay in
 * view above them.
 */
export function Follow({ track, covered = 0, motion = "game" }: { track: Track; covered?: number; motion?: keyof typeof MOTION }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  /** Where the camera looks, as a direction. */
  const aim = useRef(new Vector3())
  /** The shot followed last frame: another one is a cut. */
  const lastShot = useRef<number>(undefined)
  const { pitch: pitchRange, turn, spring } = MOTION[motion]

  // Leaving, the picture's centre goes back to the middle.
  useEffect(
    () => () => {
      camera.clearViewOffset()
      camera.aspect = size.width / size.height
      camera.updateProjectionMatrix()
    },
    [camera, size],
  )

  useFrame((_, delta) => {
    // The picture's centre above the controls: a taller frame of which the canvas is the bottom part. Set every frame,
    // since a resize puts the camera's aspect back.
    const hidden = Math.min(Math.max(0, covered), size.height * 0.45)
    const aspect = size.width / (size.height + hidden)
    const view = camera.view
    if (Math.abs(camera.aspect - aspect) > 1e-6 || (hidden > 0) !== Boolean(view?.enabled) || (view && view.offsetY !== hidden)) {
      camera.aspect = aspect
      if (hidden > 0) camera.setViewOffset(size.width, size.height + hidden, 0, hidden, size.width, size.height)
      else camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }

    const followed = track(car, rotation, ball)
    if (!followed) return
    const settings = followed.settings ?? DEFAULT_CAMERA
    const { ballCam } = followed

    // The camera orbits the car, as the game's does: car cam along the car's heading, level; ball cam along the
    // line from the car to the ball, rising and falling with it (within the motion's pitch), so the car always stays
    // between the camera and the ball, a little below the middle of the picture. The orbit turns at the swivel speed.
    if (ballCam) ahead.subVectors(ball, car)
    else ahead.set(1, 0, 0).applyQuaternion(rotation)
    const rise = ballCam ? Math.atan2(ahead.y, Math.hypot(ahead.x, ahead.z)) : 0
    ahead.y = 0
    if (ahead.lengthSq() < 1e-6) ahead.set(0, 0, 1)
    ahead.normalize()
    const pitch = MathUtils.clamp(rise, pitchRange[0], pitchRange[1])
    look.copy(ahead).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch))

    // A jump (a seek, a try starting again, the director's cut) puts the camera straight behind the car instead of
    // flying there.
    const cut = followed.shot !== lastShot.current
    lastShot.current = followed.shot
    const jumped = cut || camera.position.distanceTo(car) > 25 || aim.current.lengthSq() === 0
    if (jumped) {
      aim.current.copy(look)
      springSpeed.set(0, 0, 0)
    } else {
      const angle = aim.current.angleTo(look)
      if (angle > 1e-5) {
        const step = Math.min(angle * (1 - Math.exp(-settings.swivel * 2 * delta)), turn * delta)
        aim.current.lerp(look, step / angle).normalize()
      }
    }

    // The orbit's own up: square to where it looks, on the side of the sky.
    lift.copy(up).addScaledVector(aim.current, -aim.current.dot(up)).normalize()
    goal.copy(car).addScaledVector(aim.current, -settings.distance * UU).addScaledVector(lift, settings.height * UU)
    goal.y = Math.max(goal.y, 0.3)
    if (jumped) camera.position.copy(goal)
    else if (spring > 0) smoothDamp(camera.position, goal, springSpeed, spring, delta)
    else camera.position.lerp(goal, 1 - Math.exp(-(4 + settings.stiffness * 20) * delta))
    // It looks along the orbit, tilted by the preset's angle.
    const tilt = MathUtils.degToRad(settings.angle)
    at.copy(aim.current).multiplyScalar(Math.cos(tilt)).addScaledVector(lift, Math.sin(tilt)).add(camera.position)
    camera.lookAt(at)
    // The game's field of view is horizontal; three's is vertical (over the taller frame when the centre is moved up).
    const fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(settings.fov) / 2) / camera.aspect))
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
  })

  return null
}

const springStep = new Vector3()
const springTemp = new Vector3()

/** A critically damped spring towards `target`, settling in about `time` seconds (Game Programming Gems 4's SmoothDamp). */
function smoothDamp(current: Vector3, target: Vector3, speed: Vector3, time: number, delta: number) {
  const omega = 2 / time
  const x = omega * delta
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  springStep.subVectors(current, target)
  springTemp.copy(speed).addScaledVector(springStep, omega).multiplyScalar(delta)
  speed.addScaledVector(springTemp, -omega).multiplyScalar(decay)
  current.copy(target).add(springStep.add(springTemp).multiplyScalar(decay))
}
