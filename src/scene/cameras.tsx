import { OrbitControls } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type ComponentRef } from "react"
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three"
import type { Playback } from "../playback"
import { BALL_CAM, type CameraSettings, type Replay, type Track as ReplayTrack } from "../replay/model"
import { momentAt, poseAt, velocityAt, type Moment } from "../replay/sample"
import { type Target } from "./follow"
import { GameChase, groundContact, type GameInput } from "./rlCamera"
import { plan, shotIndex, touches } from "./director"

export type View =
  /** The game's spectator Director: behind the car about to play the ball, cutting between players (the default). */
  | { kind: "director" }
  | { kind: "free" }
  | { kind: "overhead" }
  /** Straight down on the whole pitch, Blue's goal on the left, with every car's and the ball's trail: the rotations. */
  | { kind: "tactic" }
  /** Behind a player's car, with their own camera settings. Ball cam follows what they used unless forced. */
  | { kind: "player"; car: number; ballCam: "theirs" | "on" | "off" }

/** The game's default camera preset, for players whose replay doesn't carry theirs. */
const DEFAULT_CAMERA: CameraSettings = { fov: 90, height: 100, angle: -3, distance: 270, stiffness: 0.5, swivel: 2.5, transition: 1 }
/** The game's supersonic speed (2200 uu/s, m/s). */
const SUPERSONIC = 22

const car = new Vector3()
const ball = new Vector3()
const rotation = new Quaternion()
const spin = new Quaternion()
const leftCar = new Vector3()
const leftBall = new Vector3()
const leftRotation = new Quaternion()
const arrived = new Quaternion()
const velocity = new Vector3()
const groundNormal = new Vector3(0, 1, 0)
const zeroVelocity = new Vector3()
const upNormal = new Vector3(0, 1, 0)
export { BALL_CAM_PITCH } from "./follow"

/** Where the ball was last recorded, for when it's gone (the goal explosion), scene space. */
function heldAt(track: ReplayTrack, moment: Moment, out: Vector3) {
  const pos = track.drawn ?? track.pos
  out.fromArray(pos, moment.frame * 3)
}

/** The stretches each car is wrecked for (from its demolition to the frame it's back on the pitch), per replay. */
const demolitionWindows = new WeakMap<Replay, { from: number; to: number }[][]>()
function demoedAt(replay: Replay, carIndex: number, time: number): boolean {
  let windows = demolitionWindows.get(replay)
  if (!windows) {
    windows = replay.cars.map((car) => {
      const found: { from: number; to: number }[] = []
      for (const demo of replay.demos) {
        if (demo.victim !== car.name) continue
        const frame = momentAt(replay.times, demo.time).frame
        const pos = car.drawn ?? car.pos
        if (!car.present[frame]) continue
        const [x, y, z] = [pos[frame * 3], pos[frame * 3 + 1], pos[frame * 3 + 2]]
        let to = demo.time + 4
        for (let i = frame + 1; i < replay.times.length; i++) {
          if (!car.present[i]) continue
          const dx = pos[i * 3] - x, dy = pos[i * 3 + 1] - y, dz = pos[i * 3 + 2] - z
          if (dx * dx + dy * dy + dz * dz > 4) {
            to = replay.times[i]
            break
          }
        }
        found.push({ from: demo.time, to })
      }
      return found
    })
    demolitionWindows.set(replay, windows)
  }
  return windows[carIndex]?.some((window) => time >= window.from && time < window.to) ?? false
}

/**
 * Where the followed car and the ball are, written into `car`, `rotation`
 * and `ball` each frame, and how that car's camera is set: its settings (the
 * game's default when missing) and whether ball cam is on. Nothing while the
 * car isn't on the pitch.
 */
export type Track = (car: Vector3, rotation: Quaternion, ball: Vector3) => Target | undefined

/** Drives the camera for the chosen view. */
export function Cameras({ view, replay, playback, covered = 0 }: { view: View; replay: Replay; playback: Playback; covered?: number }) {
  if (view.kind === "free" || view.kind === "overhead") return <Orbit overhead={view.kind === "overhead"} />
  if (view.kind === "tactic") return <Tactic />
  if (view.kind === "director") return <Director replay={replay} playback={playback} covered={covered} />
  const player = replay.cars[view.car]
  const track: Track = (car, rotation, ball) => {
    const moment = momentAt(replay.times, playback.time)
    const visible = poseAt(replay.ball, replay.times, moment, ball, spin)
    // After a goal the ball has exploded but the game's ball cam stays on the spot (the goal) until the reset.
    if (!visible) heldAt(replay.ball, moment, ball)
    const demolished = demoedAt(replay, view.car, playback.time)
    if (!poseAt(player, replay.times, moment, car, rotation)) {
      // A demolished car has no body for a moment; the wreck's last pose keeps the demolished camera alive.
      if (!demolished) return undefined
      const pos = player.drawn ?? player.pos
      car.fromArray(pos, moment.frame * 3)
      rotation.fromArray(player.quat, moment.frame * 4)
      velocity.set(0, 0, 0)
      return { settings: player.camera, ballCam: false, shot: view.car, time: playback.time, seek: playback.jumps, velocity, demolished: true }
    }
    const ballCam = view.ballCam === "theirs" ? (player.flags[moment.frame] & BALL_CAM) !== 0 : view.ballCam === "on"
    velocityAt(player, replay.times, moment, velocity)
    const onGround = groundContact(car, rotation, player.flags[moment.frame], groundNormal)
    return {
      settings: player.camera,
      ballCam,
      shot: view.car,
      time: playback.time,
      seek: playback.jumps,
      velocity,
      onGround,
      groundNormal,
      supersonic: velocity.length() >= SUPERSONIC,
      demolished,
    }
  }
  return <Follow track={track} covered={covered} replay={replay} playback={playback} />
}

/**
 * The Director: the game's spectator auto-camera. It cuts between the players' own views — each one's camera
 * settings and recorded ball cam, as the game's Player View does — holding on the player about to play the ball for
 * its planned shot (`director.ts`). A new shot is a hard cut: its camera rig starts fresh, behind the new car, with
 * the game's ball cam turning to the ball at its own rate (no glide between players).
 */
function Director({ replay, playback, covered }: { replay: Replay; playback: Playback; covered: number }) {
  const shots = useMemo(() => plan(replay), [replay])
  const camera = useThree((state) => state.camera)
  // For checking from the console or a test: the cuts it planned, and the camera to watch them.
  useEffect(() => void ((window as unknown as { __diretor?: unknown }).__diretor = { shots, touches: touches(replay), goals: replay.goals, cars: replay.cars.map((car) => car.name), replay, camera, playback }), [shots, replay, camera, playback])
  const track: Track = (car, rotation, ball) => {
    const shot = shots[shotIndex(shots, playback.time)]
    if (!shot) return undefined
    const player = replay.cars[shot.car]
    const moment = momentAt(replay.times, playback.time)
    const { frame } = moment
    const demolished = demoedAt(replay, shot.car, playback.time)
    if (!poseAt(player, replay.times, moment, car, rotation)) {
      if (!demolished) return undefined
      const pos = player.drawn ?? player.pos
      car.fromArray(pos, frame * 3)
      rotation.fromArray(player.quat, frame * 4)
      velocity.set(0, 0, 0)
      return { settings: player.camera, ballCam: false, shot: shot.start, time: playback.time, seek: playback.jumps, velocity, demolished: true }
    }
    if (!poseAt(replay.ball, replay.times, moment, ball, spin)) heldAt(replay.ball, moment, ball)
    velocityAt(player, replay.times, moment, velocity)
    const onGround = groundContact(car, rotation, player.flags[frame], groundNormal)
    return {
      settings: player.camera,
      ballCam: (player.flags[frame] & BALL_CAM) !== 0,
      shot: shot.start,
      time: playback.time,
      seek: playback.jumps,
      velocity,
      onGround,
      groundNormal,
      supersonic: velocity.length() >= SUPERSONIC,
      demolished,
    }
  }
  return <Follow track={track} covered={covered} replay={replay} playback={playback} />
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
 * Behind a car with the game's own camera (`GameChase`). `covered` is how much of the picture's bottom the controls
 * hide (px): the picture's centre is moved up to the middle of what's left, so the car and the ball stay in view
 * above them.
 */
export function Follow({ track, covered = 0, replay, playback }: { track: Track; covered?: number; replay?: Replay; playback?: Playback }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  const chase = useMemo(() => new GameChase(), [])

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
    if (!followed) {
      chase.reset()
      return
    }
    const settings = followed.settings ?? DEFAULT_CAMERA
    // The game's field of view is horizontal; three's is vertical (over the taller frame when the centre is moved up).
    const setFov = (horizontal: number) => {
      const fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(horizontal) / 2) / camera.aspect))
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
    }
    const input: GameInput = {
      settings,
      ballCam: followed.ballCam,
      car,
      rotation,
      velocity: followed.velocity ?? zeroVelocity,
      ball,
      onGround: followed.onGround ?? false,
      groundNormal: followed.groundNormal ?? upNormal,
      supersonic: followed.supersonic ?? false,
      shot: followed.shot,
      time: followed.time,
      seek: followed.seek,
      demolished: followed.demolished,
    }
    setFov(chase.place(camera, input, delta))
    if (replay && playback) applyShake(camera, replay, playback.time)
  })

  return null
}

const right = new Vector3()
const up = new Vector3()

/**
 * A little camera shake like the game's when the ball is struck, a car is demolished or a goal goes in. Evaluated
 * from the playhead, so a paused or stepped frame doesn't jitter.
 */
function shakeAt(replay: Replay, time: number) {
  let amplitude = 0
  for (const contact of replay.contacts ?? []) {
    const age = time - contact.time
    if (age < 0 || age >= 0.24) continue
    const frame = Math.max(0, Math.min(replay.times.length - 1, momentAt(replay.times, contact.time).frame))
    const v = replay.ball.vel
    const speed = Math.hypot(v[frame * 3], v[frame * 3 + 1], v[frame * 3 + 2])
    const strength = Math.min(1, speed / 28)
    amplitude = Math.max(amplitude, (0.012 + 0.032 * strength) * Math.pow(1 - age / 0.24, 2))
  }
  for (const goal of replay.goals) {
    const age = time - goal.time
    if (age < 0 || age >= 0.8) continue
    amplitude = Math.max(amplitude, 0.08 * Math.pow(1 - age / 0.8, 2))
  }
  for (const demo of replay.demos) {
    const age = time - demo.time
    if (age < 0 || age >= 0.55) continue
    amplitude = Math.max(amplitude, 0.055 * Math.pow(1 - age / 0.55, 2))
  }
  return amplitude
}

function applyShake(camera: PerspectiveCamera, replay: Replay, time: number) {
  const amplitude = shakeAt(replay, time)
  if (amplitude <= 0) return
  right.setFromMatrixColumn(camera.matrixWorld, 0)
  up.setFromMatrixColumn(camera.matrixWorld, 1)
  const x = Math.sin(time * 137.1) * Math.cos(time * 71.3 + 1.2)
  const y = Math.sin(time * 173.9 + 0.7) * Math.cos(time * 97.1)
  camera.position.addScaledVector(right, x * amplitude).addScaledVector(up, y * amplitude * 0.75)
  camera.updateMatrixWorld()
}
