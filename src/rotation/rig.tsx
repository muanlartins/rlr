/**
 * What the keys do to the nose, drawn on the car, for both of Girar no ar's
 * views. The nose's tip runs on a sphere; at the tip sits the box of pushes
 * the keys can give it (W/S 130 along the roof, A/D 95 along the side, the
 * corners 161), the push of this tick as its two parts and their sum, the way
 * to the mark, and the roll turning the box around the nose. The panel "visto
 * de trás" draws the same flat: the box turns with the car's roll while the
 * mark stays put, and the push splits into what goes towards the mark and
 * what goes off to the side.
 */
import { Grid, Line, useGLTF } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  BackSide,
  Box3,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Line as ThreeLine,
  Mesh,
  MeshBasicMaterial,
  type PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three"
import type { Line2 } from "three/examples/jsm/lines/Line2.js"
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js"
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js"
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js"
import { keyName, type Bindings } from "../physics/bindings"
import { BALL_MODEL, CAMERA } from "../scene/presets"
import { UU } from "../replay/model"
import { BALL_CAM_PITCH } from "../scene/cameras"
import { BALL_RADIUS } from "../scene/field"
import type { Key } from "../techniques/keys"
import { STILL, copy, level, step, type Spin, type Turn } from "./air"
import type { Way } from "./flight"
import { MARKS, TOLERANCE, type Plan } from "./marks"
import { CarModel, keysOf, quaternionOf } from "./stage"

export const PITCH = 130
export const YAW = 95
const DIAGONAL = Math.hypot(PITCH, YAW)
export const RAD = Math.PI / 180

/** What's drawn, the same in the scene and the panel. */
export const INK = { pitch: "#5ea8ff", yaw: "#c58cff", push: "#ffd23d", roll: "#ff8a2b", mark: "#ffffff", box: "#c9d6ff" }

/** The directions around the nose there are plans for, seen from behind, clockwise from the roof (to the left negative). */
const AROUND = [...new Set(MARKS.filter((m) => m.delta !== 180).map((m) => m.psi))]
export const PSIS = [...AROUND, ...AROUND.filter((psi) => psi !== 0 && psi !== 180).map((psi) => -psi)].sort((a, b) => a - b)
/** How far off the nose there are plans for. */
export const DELTAS = [...new Set(MARKS.map((m) => m.delta))].sort((a, b) => a - b)

/** A mark: `delta` degrees off the nose (as the car starts), `psi` around it. */
export interface Mark {
  delta: number
  psi: number
}

/** The plans to a mark (the left mirrored): directional air roll always, without air roll where searched. */
export function plansFor(mark: Mark): { directional: Plan; plain?: Plan } {
  const found = MARKS.find((m) => m.delta === mark.delta && (m.delta === 180 || m.psi === Math.abs(mark.psi))) ?? MARKS[0]
  if (mark.psi >= 0) return found
  const mirror = (plan: Plan): Plan => ({ arrive: plan.arrive, plan: plan.plan.map(([pitch, yaw, roll, ticks]) => [pitch, -yaw, -roll, ticks]) })
  return { directional: mirror(found.directional), plain: found.plain && mirror(found.plain) }
}

/** Where the nose has to point (game axes), from level. */
export const markOf = ({ delta, psi }: Mark) => {
  const side = [0, Math.sin(psi * RAD), Math.cos(psi * RAD)]
  return [Math.cos(delta * RAD), Math.sin(delta * RAD) * side[1], Math.sin(delta * RAD) * side[2]]
}

/** Something turning, at some tick: the car at every tick (frame i is after i ticks), the turn of each tick, when it arrived. */
export interface Track {
  frames: Spin[]
  turns: Turn[]
  tick: number
  arrive?: number
}

/** A plan played out from level for at least `ticks`, and on until the car is still (its rest is what's centred): its frames, turns and keys. */
export interface Swing {
  frames: Spin[]
  turns: Turn[]
  keys: Key[][]
  arrive: number
}

export function swing(plan: Plan, ticks: number, way: Way, invertPitch: boolean): Swing {
  const s = level()
  const frames = [copy(s)]
  const held: Turn[] = plan.plan.flatMap(([pitch, yaw, roll, n]) => Array<Turn>(n).fill({ pitch, yaw, roll }))
  const turns: Turn[] = []
  const keys: Key[][] = []
  const spinning = () => Math.hypot(s.spin[0], s.spin[1], s.spin[2]) > 0.02
  for (let i = 0; i < ticks || (spinning() && i < ticks + 360); i++) {
    const turn = held[i] ?? STILL
    turns.push(turn)
    keys.push(keysOf(turn, way, invertPitch))
    step(s, turn)
    frames.push(copy(s))
  }
  return { frames, turns, keys, arrive: plan.arrive }
}

/** The turn shown at a tick: the keys from it to the next, or (flying live) the last ones. */
const turnAt = (track: Track) => track.turns[track.tick] ?? track.turns[track.tick - 1] ?? STILL

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
/** How far the nose is from the mark, in degrees. */
export const degreesOff = (s: Spin, mark: number[]) => Math.acos(Math.max(-1, Math.min(1, dot(s.forward, mark)))) / RAD

/** How far out the nose's tip is drawn, in metres, and how long a push of 100% (W/S) is. */
const R = 2.6
const K = 0.55 / PITCH

const Y = new Vector3(0, 1, 0)
const toScene = (v: number[], to = new Vector3()) => to.set(v[0], v[2], v[1])

/** The game's field of view is horizontal, on a 16:9 screen; a canvas of any shape shows the same height of it. */
const GAME_FOV = (2 * Math.atan(Math.tan((CAMERA.fov / 2) * RAD) / (16 / 9))) / RAD

/**
 * Where the game's ball cam puts the camera (Luan's settings, `CAMERA`) with
 * the car at the origin and the ball along `towards` (scene axes), as
 * `Follow` in `scene/cameras.tsx` does: behind the car on the line from the
 * ball, rising and falling with it, tilted by the preset's angle. A ball
 * straight above or below keeps the car's heading (+x).
 */
export function ballCam(towards: Vector3) {
  const flat = new Vector3(towards.x, 0, towards.z)
  const rise = Math.atan2(towards.y, flat.length())
  if (flat.lengthSq() < 1e-6) flat.set(1, 0, 0)
  flat.normalize()
  const pitch = Math.max(BALL_CAM_PITCH[0], Math.min(BALL_CAM_PITCH[1], rise))
  const look = flat.multiplyScalar(Math.cos(pitch)).addScaledVector(Y, Math.sin(pitch))
  const lift = Y.clone().addScaledVector(look, -look.dot(Y)).normalize()
  const position = look
    .clone()
    .multiplyScalar(-CAMERA.distance * UU)
    .addScaledVector(lift, CAMERA.height * UU)
  const tilt = CAMERA.angle * RAD
  const aim = look.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(lift, Math.sin(tilt))
  return { position, target: position.clone().addScaledVector(aim, CAMERA.distance * UU) }
}

/**
 * Each view's camera, as each new ball starts: where the game's ball cam
 * would be, with Luan's settings, so what's seen is what the game shows.
 * Dragging turns it round from there.
 */
export function Framing({ towards }: { towards: Vector3 }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const controls = useThree((state) => state.controls) as { target: Vector3; update: () => void } | null
  const { x, y, z } = towards
  useEffect(() => {
    camera.clearViewOffset()
    camera.fov = GAME_FOV
    camera.updateProjectionMatrix()
    const { position, target } = ballCam(new Vector3(x, y, z))
    camera.position.copy(position)
    camera.lookAt(target)
    if (controls) {
      controls.target.copy(target)
      controls.update()
    }
  }, [x, y, z, camera, controls])
  return null
}

/** Where the ball is for a mark, in scene axes: as far as makes its edge 6° off its centre, seen from the car, so "within the ball" is the nose inside the real ball. */
export const ballAt = (mark: Mark) => toScene(markOf(mark)).multiplyScalar(BALL_RADIUS / Math.tan(TOLERANCE * RAD))

/** The game's ball. */
export function GameBall({ at }: { at: Vector3 }) {
  const { scene } = useGLTF(BALL_MODEL)
  const model = useMemo(() => {
    const copy = scene.clone(true)
    copy.scale.setScalar(BALL_RADIUS / (new Box3().setFromObject(scene).getSize(new Vector3()).x / 2))
    return copy
  }, [scene])
  return <primitive object={model} position={at} />
}

/** Where the floor is drawn, metres below the car: it hangs in the air, a jump or two up. */
export const FLOOR = -3

/**
 * Something to see depth against: a sky darkening up from the horizon (Klein blue, far darker below), and a
 * grid on the floor fading into the distance.
 */
export function Backdrop() {
  const sky = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        // Linear colours: the output pass turns them to the screen's.
        vertexShader: "varying vec3 v; void main() { v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `varying vec3 v;
          void main() {
            vec3 top = vec3(0.002, 0.004, 0.016);
            vec3 horizon = vec3(0.010, 0.024, 0.095);
            vec3 below = vec3(0.001, 0.002, 0.008);
            vec3 c = v.y > 0.0 ? mix(horizon, top, smoothstep(0.0, 0.55, v.y)) : mix(horizon, below, smoothstep(0.0, 0.18, -v.y));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    [],
  )
  return (
    <>
      <mesh material={sky} renderOrder={-1}>
        <sphereGeometry args={[70, 32, 16]} />
      </mesh>
      <Grid
        position={[0, FLOOR, 0]}
        infiniteGrid
        cellSize={1}
        cellThickness={0.6}
        cellColor="#1d3170"
        sectionSize={4}
        sectionThickness={1.1}
        sectionColor="#3557c4"
        fadeDistance={45}
        fadeStrength={1.6}
      />
    </>
  )
}

/** A soft round shadow on the floor, under something: its mesh (move `position.x`/`z`), and a tint for its colour and strength. */
export function floorSpot() {
  const texture = SPOT_TEXTURE()
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
  const mesh = new Mesh(new PlaneGeometry(2.4, 2.4), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = FLOOR + 0.01
  return {
    mesh,
    tint: (colour: string, strength: number) => {
      material.color.set(colour)
      material.opacity = strength
    },
  }
}

/** A white disc fading out from its middle, made once. */
let spotTexture: CanvasTexture | undefined
function SPOT_TEXTURE() {
  if (spotTexture) return spotTexture
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 64
  const g = canvas.getContext("2d")!
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, "rgba(255,255,255,0.55)")
  fade.addColorStop(0.5, "rgba(255,255,255,0.22)")
  fade.addColorStop(1, "rgba(255,255,255,0)")
  g.fillStyle = fade
  g.fillRect(0, 0, 64, 64)
  spotTexture = new CanvasTexture(canvas)
  return spotTexture
}

/** Bloom on what's drawn bright (the arrows, the mark), as the Losfeld visualizer has it. */
export function Bloom() {
  const { gl, scene, camera, size } = useThree()
  const composer = useMemo(() => {
    const made = new EffectComposer(gl)
    made.addPass(new RenderPass(scene, camera))
    made.addPass(new UnrealBloomPass(new Vector2(256, 256), 0.6, 0.4, 0.72))
    made.addPass(new OutputPass())
    return made
  }, [gl, scene, camera])
  useEffect(() => {
    composer.setPixelRatio(gl.getPixelRatio())
    composer.setSize(size.width, size.height)
  }, [composer, gl, size])
  useEffect(() => () => composer.dispose(), [composer])
  useFrame((_, delta) => composer.render(delta), 1)
  return null
}

/** The lights and background every view's scene has. */
export function Lights() {
  return (
    <>
      <color attach="background" args={["#050a1a"]} />
      <hemisphereLight args={["#c9d6ff", "#0b1430", 1.1]} />
      <directionalLight position={[-3, 6, 2]} intensity={2.2} />
      <directionalLight position={[4, 2, -3]} intensity={0.6} color="#85a7ff" />
      {/* From behind, where the camera often is, or the car's back is a dark shape. */}
      <directionalLight position={[-6, 3, 1]} intensity={1.4} />
    </>
  )
}

/** An arrow from `from` along `vec`: a shaft and a head, `radius` thick. */
function makeArrow(colour: string, radius: number, opacity = 1) {
  const material = new MeshBasicMaterial({ color: colour, toneMapped: false, transparent: opacity < 1, opacity })
  const group = new Group()
  const length = radius * 7
  const shaft = new Mesh(new CylinderGeometry(radius, radius, 1, 10).translate(0, 0.5, 0), material)
  const head = new Mesh(new ConeGeometry(radius * 2.6, length, 16).translate(0, length / 2, 0), material)
  group.add(shaft, head)
  const along = new Vector3()
  return {
    group,
    set(from: Vector3, vec: Vector3) {
      const total = vec.length()
      group.visible = total > 1e-3
      if (!group.visible) return
      group.position.copy(from)
      group.quaternion.setFromUnitVectors(Y, along.copy(vec).divideScalar(total))
      const h = Math.min(length, total * 0.45)
      shaft.scale.set(1, total - h, 1)
      head.position.y = total - h
      head.scale.setScalar(h / length)
    },
  }
}

/** A line whose points change every frame; dashed or not. */
function makeLine(colour: string, points: number, { dashed = false, opacity = 1 } = {}) {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(points * 3), 3))
  const material = dashed
    ? new LineDashedMaterial({ color: colour, dashSize: 0.06, gapSize: 0.05, transparent: true, opacity, toneMapped: false })
    : new LineBasicMaterial({ color: colour, transparent: true, opacity, toneMapped: false })
  const line = new ThreeLine(geometry, material)
  return {
    line,
    set(vectors: Vector3[]) {
      const at = geometry.getAttribute("position") as Float32BufferAttribute
      vectors.forEach((v, i) => at.setXYZ(i, v.x, v.y, v.z))
      at.needsUpdate = true
      geometry.computeBoundingSphere()
      if (dashed) line.computeLineDistances()
    },
  }
}

const dashedSegments = (colour: string, opacity: number, size: number) => {
  const segments = new LineSegments(new BufferGeometry(), new LineDashedMaterial({ color: colour, dashSize: size, gapSize: size, transparent: true, opacity }))
  segments.geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(4 * 3), 3))
  return segments
}

/**
 * The car as `read` gives it (each frame), and on the tip of its nose what the
 * keys do; its trail, the mark, and every mark as far off as this one.
 */
export function NoseRig({ read, team, body, trail, mark }: { read: () => Track; team: 0 | 1; body?: string; trail: string; mark: Mark }) {
  const car = useRef<Group>(null)
  const path = useRef<Line2>(null)
  const parts = useMemo(() => {
    const flat = (colour: string, opacity = 1) => new MeshBasicMaterial({ color: colour, toneMapped: false, transparent: opacity < 1, opacity })
    const tip = new Mesh(new SphereGeometry(0.05, 16, 12), flat("#ffffff"))
    const corners = [...Array(8)].map(() => new Mesh(new SphereGeometry(0.022, 10, 8), flat(INK.box, 0.6)))
    const lit = new Mesh(new SphereGeometry(0.045, 12, 10), flat(INK.push))
    const nose = makeLine("#ffffff", 2, { opacity: 0.3 })
    const box = makeLine(INK.box, 5, { opacity: 0.55 })
    const diagonals = dashedSegments(INK.box, 0.3, 0.04)
    const sides = dashedSegments("#ffffff", 0.45, 0.03)
    const pitch = makeArrow(INK.pitch, 0.012)
    const yaw = makeArrow(INK.yaw, 0.012)
    const push = makeArrow(INK.push, 0.022)
    const way = makeArrow(INK.mark, 0.008, 0.7)
    const rolls = [makeLine(INK.roll, 24), makeLine(INK.roll, 24)]
    const heads = [0, 1].map(() => new Mesh(new ConeGeometry(0.045, 0.12, 14).translate(0, 0.06, 0), flat(INK.roll)))
    const group = new Group()
    group.add(tip, lit, ...corners, nose.line, box.line, diagonals, sides, pitch.group, yaw.group, push.group, way.group, ...rolls.map((r) => r.line), ...heads)
    return { group, tip, corners, lit, nose, box, diagonals, sides, pitch, yaw, push, way, rolls, heads }
  }, [])

  const target = useMemo(() => markOf(mark), [mark])
  const markAt = useMemo(() => toScene(target).multiplyScalar(R), [target])
  const ball = useMemo(() => ballAt(mark), [mark])
  const facing = useMemo(() => new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), markAt.clone().normalize()), [markAt])
  /** The shortest way for the nose, from where it starts to the mark: an arc of a great circle. */
  const arc = useMemo(() => {
    const start = new Vector3(1, 0, 0)
    const to = toScene(target)
    const across = to.clone().addScaledVector(start, -to.dot(start))
    if (across.length() < 1e-6) across.copy(toScene(markOf({ delta: 90, psi: mark.psi })))
    across.normalize()
    return [...Array(49).keys()].map((i) => {
      const a = (i / 48) * mark.delta * RAD
      return start.clone().multiplyScalar(Math.cos(a)).addScaledVector(across, Math.sin(a)).multiplyScalar(R)
    })
  }, [target, mark])
  const v = useMemo(
    () => ({ f: new Vector3(), u: new Vector3(), r: new Vector3(), m: new Vector3(), tip: new Vector3(), a: new Vector3(), b: new Vector3(), c: new Vector3(), d: new Vector3() }),
    [],
  )
  const shown = useRef({ frames: [] as Spin[], tick: -1 })

  useFrame(() => {
    const track = read()
    const s = track.frames[Math.min(track.tick, track.frames.length - 1)]
    if (!s) return
    const turn = turnAt(track)
    if (car.current) quaternionOf(s, car.current.quaternion)
    // The trail, redrawn only when the tick or the run changes.
    if (path.current && (shown.current.frames !== track.frames || shown.current.tick !== track.tick)) {
      shown.current = { frames: track.frames, tick: track.tick }
      const points: number[] = []
      for (let i = 0; i <= track.tick && i < track.frames.length; i++) {
        const f = track.frames[i].forward
        points.push(f[0] * R, f[2] * R, f[1] * R)
      }
      path.current.visible = points.length >= 6
      if (path.current.visible) path.current.geometry.setPositions(points)
    }

    const { f, u, r, m, tip, a, b, c, d } = v
    toScene(s.forward, f)
    toScene(s.up, u)
    toScene(s.right, r)
    tip.copy(f).multiplyScalar(R)
    const p = parts
    p.tip.position.copy(tip)
    p.nose.set([new Vector3(), tip])

    // The box of pushes, in the plane square to the nose: roof up, right to the right.
    const corner = (i: number, j: number, to: Vector3) =>
      to
        .copy(tip)
        .addScaledVector(u, i * PITCH * K)
        .addScaledVector(r, j * YAW * K)
    p.box.set([corner(1, -1, new Vector3()), corner(1, 1, new Vector3()), corner(-1, 1, new Vector3()), corner(-1, -1, new Vector3()), corner(1, -1, new Vector3())])
    const spots: [number, number][] = [
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ]
    spots.forEach(([i, j], n) => corner(i, j, p.corners[n].position))
    const diagonals = p.diagonals.geometry.getAttribute("position") as Float32BufferAttribute
    ;[corner(1, 1, a), corner(-1, -1, b), corner(1, -1, c), corner(-1, 1, d)].forEach((x, n) => diagonals.setXYZ(n, x.x, x.y, x.z))
    diagonals.needsUpdate = true
    p.diagonals.computeLineDistances()

    // This tick's push, as its two parts and their sum.
    const pitchPart = a.copy(u).multiplyScalar(turn.pitch * PITCH * K)
    const yawPart = b.copy(r).multiplyScalar(turn.yaw * YAW * K)
    const sum = c.copy(pitchPart).add(yawPart)
    p.pitch.set(tip, pitchPart)
    p.yaw.set(tip, yawPart)
    p.push.set(tip, sum)
    p.pitch.group.visible &&= !!turn.yaw
    p.yaw.group.visible &&= !!turn.pitch
    p.lit.visible = !!(turn.pitch || turn.yaw)
    p.lit.position.copy(tip).add(sum)
    const sides = p.sides.geometry.getAttribute("position") as Float32BufferAttribute
    const both = !!(turn.pitch && turn.yaw)
    p.sides.visible = both
    if (both) {
      const end = m.copy(tip).add(sum)
      d.copy(tip).add(pitchPart)
      sides.setXYZ(0, d.x, d.y, d.z)
      sides.setXYZ(1, end.x, end.y, end.z)
      d.copy(tip).add(yawPart)
      sides.setXYZ(2, d.x, d.y, d.z)
      sides.setXYZ(3, end.x, end.y, end.z)
      sides.needsUpdate = true
      p.sides.computeLineDistances()
    }

    // The way to the mark from where the nose is: along the sphere, as long as a push of 125%.
    m.copy(markAt).normalize()
    const towards = d.copy(m).addScaledVector(f, -m.dot(f))
    const done = track.arrive !== undefined && track.tick >= track.arrive
    p.way.set(tip, !done && towards.length() > 0.02 ? towards.normalize().multiplyScalar(PITCH * K * 1.25) : towards.set(0, 0, 0))

    // The roll: two arcs around the nose, beyond the box, the way the roof goes.
    const turning = turn.roll
    p.rolls.forEach((line, n) => {
      line.line.visible = !!turning
      p.heads[n].visible = !!turning
      if (!turning) return
      const radius = DIAGONAL * K + 0.12
      const from = (n * 180 - 35) * RAD
      const sweep = 100 * RAD
      const points = [...Array(24).keys()].map((i) => {
        const angle = from + (i / 23) * sweep
        return new Vector3()
          .copy(tip)
          .addScaledVector(u, Math.cos(angle) * radius)
          .addScaledVector(r, Math.sin(angle) * radius)
      })
      line.set(points)
      // E rolls the roof to the right: the angle from the roof towards the right grows.
      const endAngle = turning > 0 ? from + sweep : from
      const head = p.heads[n]
      head.position.copy(turning > 0 ? points[23] : points[0])
      const tangent = a.copy(u).multiplyScalar(-Math.sin(endAngle)).addScaledVector(r, Math.cos(endAngle)).multiplyScalar(turning)
      head.quaternion.setFromUnitVectors(Y, tangent.normalize())
    })
  })

  return (
    <>
      <group ref={car}>
        <CarModel team={team} body={body} />
      </group>
      <primitive object={parts.group} />
      <GameBall at={ball} />
      <Line ref={path} points={[0, 0, 0, 0, 0, 0.01]} color={trail} lineWidth={3} transparent opacity={0.9} />
      <Line points={arc} color="#ffffff" lineWidth={1} dashed dashSize={0.08} gapSize={0.08} transparent opacity={0.35} />
      <group position={markAt} quaternion={facing}>
        <mesh>
          <torusGeometry args={[R * Math.tan(TOLERANCE * RAD), 0.012, 8, 48]} />
          <meshBasicMaterial color={INK.mark} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.035, 12, 10]} />
          <meshBasicMaterial color={INK.mark} toneMapped={false} />
        </mesh>
      </group>
    </>
  )
}

/** `read` as state, re-read every animation frame and kept only when its tick or run changes. */
function useTrack(read: () => Track) {
  const [track, setTrack] = useState(read)
  const latest = useRef(read)
  latest.current = read
  useEffect(() => {
    let frame = 0
    const loop = () => {
      frame = requestAnimationFrame(loop)
      const now = latest.current()
      setTrack((was) => (was.tick === now.tick && was.frames === now.frames && was.arrive === now.arrive ? was : { ...now }))
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [])
  return track
}

/**
 * Seen from behind, the box as the car's roll leaves it, the way to the mark
 * where it is, the push of this moment, and how much of it goes towards the
 * mark. The frame is the car's as it would be without rolling: the start's,
 * carried with the nose the shortest way.
 */
export function Rear({ read, mark, bindings }: { read: () => Track; mark: Mark; bindings: Bindings }) {
  const track = useTrack(read)
  const target = useMemo(() => markOf(mark), [mark])
  const s = track.frames[Math.min(track.tick, track.frames.length - 1)] ?? level()
  const turn = turnAt(track)
  const { roofAngle, markAngle } = rearFrame(s, target)
  const k = 52 / PITCH
  const w = YAW * k
  const h = PITCH * k
  const push = [turn.yaw * YAW, -turn.pitch * PITCH]
  const strength = Math.hypot(push[0], push[1])
  // How the push splits along the way to the mark and across it, in the car's own frame.
  const toMark = (markAngle - roofAngle) * RAD
  const along = (turn.pitch * PITCH * Math.cos(toMark) + turn.yaw * YAW * Math.sin(toMark)) / PITCH
  const across = Math.abs(-turn.pitch * PITCH * Math.sin(toMark) + turn.yaw * YAW * Math.cos(toMark)) / PITCH
  const arrived = (track.arrive !== undefined && track.tick >= track.arrive) || degreesOff(s, target) < 1
  const roof = pitchKey(bindings, "roof")
  const floor = pitchKey(bindings, "floor")
  const left = keyName(bindings.keys.left)
  const right = keyName(bindings.keys.right)
  const labels: [number, number, string][] = [
    [0, -h - 9, roof],
    [0, h + 15, floor],
    [-w - 11, 4, left],
    [w + 11, 4, right],
    [-w - 13, -h - 6, `${roof}+${left}`],
    [w + 13, -h - 6, `${roof}+${right}`],
    [-w - 13, h + 12, `${floor}+${left}`],
    [w + 13, h + 12, `${floor}+${right}`],
  ]
  const ray = (angle: number, length: number) => [Math.sin(angle * RAD) * length, -Math.cos(angle * RAD) * length]
  const [mx, my] = ray(markAngle, 92)
  const roll = turn.roll
  return (
    <div className="pointer-events-none absolute right-3 top-3 rounded-xl bg-[#0b1430]/80 p-2 backdrop-blur">
      <p className="text-center text-[11px] text-white/50">visto de trás</p>
      <svg viewBox="-104 -104 208 208" width={176} height={176}>
        <circle r={DIAGONAL * k} fill="none" stroke="white" strokeOpacity={0.08} strokeDasharray="2 4" />
        {!arrived && (
          <g opacity={0.85}>
            <line x1={0} y1={0} x2={mx} y2={my} stroke={INK.mark} strokeDasharray="4 3" strokeWidth={1.2} />
            <circle cx={mx} cy={my} r={4} fill="none" stroke={INK.mark} strokeWidth={1.5} />
          </g>
        )}
        <g transform={`rotate(${roofAngle})`}>
          <rect x={-w} y={-h} width={2 * w} height={2 * h} rx={2} fill={INK.box} fillOpacity={0.05} stroke={INK.box} strokeOpacity={0.5} />
          <line x1={-w} y1={-h} x2={w} y2={h} stroke={INK.box} strokeOpacity={0.15} strokeDasharray="3 3" />
          <line x1={w} y1={-h} x2={-w} y2={h} stroke={INK.box} strokeOpacity={0.15} strokeDasharray="3 3" />
          <rect x={-17} y={-4} width={34} height={12} rx={3} fill="#2a3352" stroke="#c9ced8" strokeOpacity={0.5} />
          <path d="M -10 -4 L -7 -10 L 7 -10 L 10 -4 Z" fill="#3a4466" stroke="#c9ced8" strokeOpacity={0.5} />
          {labels.map(([x, y, text]) => (
            <text key={text} x={x} y={y} transform={`rotate(${-roofAngle} ${x} ${y})`} textAnchor="middle" fontSize={8.5} fill="white" fillOpacity={0.5}>
              {text}
            </text>
          ))}
          {turn.pitch !== 0 && turn.yaw !== 0 && (
            <>
              <line x1={0} y1={push[1] * k} x2={push[0] * k} y2={push[1] * k} stroke="white" strokeOpacity={0.4} strokeDasharray="2 2" />
              <line x1={push[0] * k} y1={0} x2={push[0] * k} y2={push[1] * k} stroke="white" strokeOpacity={0.4} strokeDasharray="2 2" />
            </>
          )}
          {turn.pitch !== 0 && <line x1={0} y1={0} x2={0} y2={push[1] * k} stroke={INK.pitch} strokeWidth={2} />}
          {turn.yaw !== 0 && <line x1={0} y1={0} x2={push[0] * k} y2={0} stroke={INK.yaw} strokeWidth={2} />}
          {strength > 0 && (
            <>
              <line x1={0} y1={0} x2={push[0] * k} y2={push[1] * k} stroke={INK.push} strokeWidth={3} strokeLinecap="round" />
              <circle cx={push[0] * k} cy={push[1] * k} r={3.5} fill={INK.push} />
            </>
          )}
        </g>
        {roll !== 0 && (
          <g stroke={INK.roll} strokeWidth={2.2} fill="none" transform={roll < 0 ? "scale(-1 1)" : undefined}>
            <path d="M -30 -88 A 92 92 0 0 1 60 -70" />
            <path d="M 60 -70 l -9 -1 M 60 -70 l -3 8" strokeLinecap="round" />
          </g>
        )}
      </svg>
      <div className="mt-1 w-[176px] space-y-1 text-[11px]">
        {arrived ? (
          <p className="py-[3px] text-center text-white/60">{strength > 0 ? "na bola: o resto é frear o giro" : "na bola"}</p>
        ) : (
          <>
            <Bar label={along < -0.01 ? "freia" : "pro alvo"} value={Math.abs(along)} colour={along < -0.01 ? "#8d97b5" : INK.push} />
            <Bar label="desvia" value={across} colour="#ff6b6b" />
          </>
        )}
      </div>
    </div>
  )
}

function Bar({ label, value, colour }: { label: string; value: number; colour: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-[46px] text-white/55">{label}</span>
      <span className="relative h-1.5 flex-1 rounded-full bg-white/10">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (value / (DIAGONAL / PITCH)) * 100)}%`, background: colour }} />
      </span>
      <span className="w-[32px] text-right tabular-nums text-white/70">{Math.round(value * 100)}%</span>
    </div>
  )
}

/** The key that turns the nose to the roof or the floor, as the player has pitch. */
export const pitchKey = (bindings: Bindings, to: "roof" | "floor") => keyName(bindings.keys[(to === "roof") !== bindings.invertPitch ? "back" : "forward"])

/**
 * The frame the panel draws in: the start's roof and right carried with the
 * nose the shortest way (so only rolling turns the box in it), the roof's
 * angle in it and the mark's, in degrees clockwise from its roof.
 */
function rearFrame(s: Spin, mark: number[]) {
  const start = level()
  const f = s.forward
  const axis = cross(start.forward, f)
  const sin = Math.hypot(axis[0], axis[1], axis[2])
  const cos = dot(start.forward, f)
  const carry = (v: number[]) => {
    if (sin < 1e-9) return v
    const k = axis.map((x) => x / sin)
    const kv = cross(k, v)
    const kd = dot(k, v)
    return v.map((x, i) => x * cos + kv[i] * sin + k[i] * kd * (1 - cos))
  }
  const up = carry(start.up)
  const right = carry(start.right)
  const angle = (v: number[]) => Math.atan2(dot(v, right), dot(v, up)) / RAD
  const towards = mark.map((x, i) => x - dot(mark, f) * f[i])
  return { roofAngle: angle(s.up), markAngle: angle(towards) }
}

/** Where the mark is around the nose, seen from behind: a dot per direction around the car; click one. */
export function Dial({ psi, onPsi, disabled }: { psi: number; onPsi: (psi: number) => void; disabled?: boolean }) {
  const [hover, setHover] = useState<number>()
  const ray = (angle: number, length: number) => [Math.sin(angle * RAD) * length, -Math.cos(angle * RAD) * length]
  const shown = hover ?? psi
  const name = (p: number) => {
    const a = Math.abs(p)
    const side = p < 0 ? "esquerda" : "direita"
    return a === 0 ? "teto" : a === 180 ? "chão" : a === 90 ? side : `${side}, ${a < 90 ? `${a}° do teto` : `${180 - a}° do chão`}`
  }
  return (
    <figure className={`flex shrink-0 flex-col items-center ${disabled ? "opacity-35" : ""}`}>
      <svg viewBox="-86 -86 172 172" width={184} height={184} role="group" aria-label="Pra que lado fica a bola" onMouseLeave={() => setHover(undefined)}>
        <circle r={62} fill="none" stroke="#5b78d6" strokeOpacity={0.35} />
        <rect x={-16} y={-3} width={32} height={11} rx={3} fill="#2a3352" stroke="#c9ced8" strokeOpacity={0.5} />
        <path d="M -9 -3 L -7 -9 L 7 -9 L 9 -3 Z" fill="#3a4466" stroke="#c9ced8" strokeOpacity={0.5} />
        {[0, 1, 2, 3].map((n) => {
          const [x, y] = ray(n * 90, 78)
          return (
            <text key={n} x={x} y={y + 3} textAnchor="middle" fontSize={9} fill="white" fillOpacity={0.45}>
              {["teto", "dir.", "chão", "esq."][n]}
            </text>
          )
        })}
        {(() => {
          const [x, y] = ray(shown, 52)
          return <line x1={0} y1={0} x2={x} y2={y} stroke="white" strokeOpacity={hover !== undefined && hover !== psi ? 0.3 : 0.6} strokeDasharray="3 3" />
        })()}
        {PSIS.map((p) => {
          const [x, y] = ray(p, 62)
          const on = p === psi
          const corner = Math.abs(Math.abs(p) - 36) < 1 || Math.abs(Math.abs(p) - 144) < 1
          return (
            <g key={p} onClick={() => !disabled && onPsi(p)} onMouseEnter={() => setHover(p)} className={disabled ? "" : "cursor-pointer"} role="button" aria-label={name(p)}>
              <circle cx={x} cy={y} r={11} fill="transparent" />
              {hover === p && !on && <circle cx={x} cy={y} r={8} fill="white" fillOpacity={0.15} />}
              <circle cx={x} cy={y} r={on ? 7.5 : 5} fill={on ? "#ffffff" : corner ? INK.push : "#c9d6ff"} fillOpacity={on ? 1 : 0.75} />
            </g>
          )
        })}
      </svg>
      <figcaption className="text-center text-[11px] text-white/55">{disabled ? "bem atrás: qualquer lado" : name(shown)}</figcaption>
    </figure>
  )
}

/** A view's name, and the time so far and how far the nose still is, or when it got there (and how near the centre). */
export function Status({ name, colour, read, mark, note }: { name: string; colour: string; read: () => Track; mark: Mark; note?: string }) {
  const track = useTrack(read)
  const target = useMemo(() => markOf(mark), [mark])
  const s = track.frames[Math.min(track.tick, track.frames.length - 1)] ?? level()
  const done = track.arrive !== undefined && track.tick >= track.arrive
  const off = degreesOff(s, target)
  const time = (ticks: number) => `${(ticks / 120).toFixed(2).replace(".", ",")} s`
  return (
    <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-[#0b1430]/80 px-3 py-2 backdrop-blur">
      <p className="flex items-center gap-1.5 text-[14px] font-medium">
        <span className="h-2 w-2 rounded-full" style={{ background: colour }} />
        {name}
      </p>
      <p className={`mt-0.5 tabular-nums ${done ? "text-white" : "text-white/55"}`}>
        {note ??
          (done ? `na bola: ${time(track.arrive!)}${off >= 0.5 ? ` · ${off.toFixed(1).replace(".", ",")}° do centro` : ""}` : `${time(track.tick)} · faltam ${Math.round(off)}°`)}
      </p>
    </div>
  )
}
