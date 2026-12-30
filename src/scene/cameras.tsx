import { OrbitControls } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type ComponentRef } from "react"
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three"
import type { Playback } from "../playback"
import { BALL_CAM, type CameraSettings, type Replay, type Track as ReplayTrack } from "../replay/model"
import { momentAt, poseAt, velocityAt, type Moment } from "../replay/sample"
import { Chase, type Target } from "./follow"
import { GameChase, groundContact, type GameInput } from "./rlCamera"
import { glide, plan, shotIndex, touches } from "./director"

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
/** The Director's own: a little further back and higher than a player's, a narrower view, so the play around the car shows. */
const DIRECTOR_CAMERA: CameraSettings = { fov: 100, height: 130, angle: -5, distance: 340, stiffness: 0.45, swivel: 4 }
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

/**
 * The shot being left while the camera glides to the current one (the Director's), as a `Track` does, with how far
 * (0–1) the glide has gone. Nothing once it's over.
 */
export type Leaving = (car: Vector3, rotation: Quaternion, ball: Vector3) => { target: Target; weight: number } | undefined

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
 * The Director: its planned shots (`director.ts`), each behind its car with ball cam on. A new shot glides there from
 * the last one's car (`glide`), unless that car has gone.
 */
function Director({ replay, playback, covered }: { replay: Replay; playback: Playback; covered: number }) {
  const shots = useMemo(() => plan(replay), [replay])
  const camera = useThree((state) => state.camera)
  // For checking from the console or a test: the cuts it planned, and the camera to watch them.
  useEffect(() => void ((window as unknown as { __diretor?: unknown }).__diretor = { shots, touches: touches(replay), goals: replay.goals, cars: replay.cars.map((car) => car.name), replay, camera, playback }), [shots, replay, camera, playback])
  const behind = (index: number, car: Vector3, rotation: Quaternion, ball: Vector3): Target | undefined => {
    const shot = shots[index]
    if (!shot) return undefined
    const moment = momentAt(replay.times, playback.time)
    if (!poseAt(replay.cars[shot.car], replay.times, moment, car, rotation)) return undefined
    const visible = poseAt(replay.ball, replay.times, moment, ball, spin)
    return { settings: DIRECTOR_CAMERA, ballCam: visible, shot: shot.start, time: playback.time, seek: playback.jumps }
  }
  const track: Track = (car, rotation, ball) => behind(shotIndex(shots, playback.time), car, rotation, ball)
  const leaving: Leaving = (car, rotation, ball) => {
    const index = shotIndex(shots, playback.time)
    const seconds = glide(replay, shots, index)
    const weight = seconds > 0 ? (playback.time - shots[index].start) / seconds : 1
    if (weight >= 1 || weight < 0) return undefined
    const target = behind(index - 1, car, rotation, ball)
    return target && { target, weight }
  }
  return <Follow track={track} leaving={leaving} covered={covered} motion="director" replay={replay} playback={playback} />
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
 * Behind a car, with its player's camera settings, like the game. `covered` is how much of the picture's bottom the
 * controls hide (px): the picture's centre is moved up to the middle of what's left, so the car and the ball stay in
 * view above them.
 */
export function Follow({ track, leaving, covered = 0, motion = "game", replay, playback }: { track: Track; leaving?: Leaving; covered?: number; motion?: "director" | "game"; replay?: Replay; playback?: Playback }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  // One smoothed rig per shot, so the one being left keeps moving with its car while the camera glides away from it.
  const chases = useMemo(() => new Map<number | undefined, Chase>(), [])
  const gameChases = useMemo(() => new Map<number | undefined, GameChase>(), [])
  const ghost = useMemo(() => new PerspectiveCamera(), [])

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
    if (!followed) {
      chases.clear()
      gameChases.clear()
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
    if (motion === "game") {
      // A player's camera: the game's own ball cam / car cam and the blend between them.
      let rig = gameChases.get(followed.shot)
      if (!rig) gameChases.set(followed.shot, (rig = new GameChase()))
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
      setFov(rig.place(camera, input, delta))
      for (const shot of gameChases.keys()) if (shot !== followed.shot) gameChases.delete(shot)
    } else {
      setFov(settings.fov)
      const rig = (shot: number | undefined) => {
        let chase = chases.get(shot)
        if (!chase) chases.set(shot, (chase = new Chase()))
        return chase
      }
      rig(followed.shot).place(camera, car, rotation, ball, followed, settings, motion, delta)
      const left = leaving?.(leftCar, leftRotation, leftBall)
      if (left) {
        ghost.fov = camera.fov
        ghost.aspect = camera.aspect
        rig(left.target.shot).place(ghost, leftCar, leftRotation, leftBall, left.target, settings, motion, delta)
        // Ease in and out (smootherstep): no jolt leaving the old car nor arriving at the new one.
        const w = left.weight
        const eased = w * w * w * (w * (w * 6 - 15) + 10)
        camera.position.lerpVectors(ghost.position, camera.position, eased)
        // From a copy: slerpQuaternions copies its first argument into the camera's own before reading the second.
        camera.quaternion.copy(arrived.copy(camera.quaternion)).slerpQuaternions(ghost.quaternion, arrived, eased)
        camera.updateMatrixWorld()
      }
      // Only the rigs in use stay.
      for (const shot of chases.keys()) if (shot !== followed.shot && shot !== left?.target.shot) chases.delete(shot)
    }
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
