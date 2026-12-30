import { useFrame, useThree } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  type Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type PerspectiveCamera,
} from "three"
import type { Playback } from "../playback"
import { momentAt, poseAt } from "../replay/sample"
import type { Car, Replay } from "../replay/model"
import { BACK, TEAMS } from "./field"

/* -------------------------------------------------------------------------- */
/* helpers                                                                     */
/* -------------------------------------------------------------------------- */

const origin = new Vector3()
const carPosition = new Vector3()
const carRotation = new Quaternion()
const goalOrigin = new Vector3()

function lastPresent(track: Replay["ball"], times: Float32Array, time: number, out: Vector3) {
  let frame = momentAt(times, time).frame
  while (frame >= 0 && !track.present[frame]) frame--
  if (frame < 0) return false
  out.fromArray(track.drawn ?? track.pos, frame * 3)
  return true
}

function lastPresentCar(car: Car, times: Float32Array, time: number, out: Vector3) {
  let frame = momentAt(times, time).frame
  while (frame >= 0 && !car.present[frame]) frame--
  if (frame < 0) return false
  out.fromArray(car.drawn ?? car.pos, frame * 3)
  return true
}

function ballSpeedAt(replay: Replay, time: number) {
  const frame = Math.max(0, Math.min(replay.times.length - 1, momentAt(replay.times, time).frame))
  const v = replay.ball.vel
  return Math.hypot(v[frame * 3], v[frame * 3 + 1], v[frame * 3 + 2])
}

function hash(seed: number) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/** Where a goal's explosion happens: where the ball was when it went in, or the back of the goal. */
function goalPoint(replay: Replay, goal: Replay["goals"][number], out: Vector3) {
  if (lastPresent(replay.ball, replay.times, goal.time, out)) return out
  const z = goal.team === 0 ? BACK - 1.5 : -(BACK - 1.5)
  return out.set(0, 1.8, z)
}

/* -------------------------------------------------------------------------- */
/* shockwave blasts (demolitions and goals)                                    */
/* -------------------------------------------------------------------------- */

const BLAST_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`
const BLAST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.4);
    float a = (0.16 + 0.84 * rim) * uOpacity;
    gl_FragColor = vec4(uColor * (0.45 + 1.9 * rim), a);
  }
`

interface Blast {
  sphere: Mesh
  ring: Mesh
  material: ShaderMaterial
  ringMaterial: MeshBasicMaterial
}

function makeBlasts(count: number, ringScale: number) {
  const sphereGeometry = new SphereGeometry(1, 24, 16)
  const ringGeometry = new RingGeometry(0.78, 1, 56)
  return Array.from({ length: count }, () => {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uColor: { value: new Color(1, 1, 1) }, uOpacity: { value: 0 } },
      vertexShader: BLAST_VERTEX,
      fragmentShader: BLAST_FRAGMENT,
    })
    const sphere = new Mesh(sphereGeometry, material)
    sphere.renderOrder = 3
    const ringMaterial = new MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
    const ring = new Mesh(ringGeometry, ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.scale.setScalar(ringScale)
    ring.renderOrder = 2
    return { sphere, ring, material, ringMaterial }
  })
}

const DEMO_TIME = 0.85
const GOAL_TIME = 1.55

/** Demolitions: an orange blast and floor shockwave where the victim was. */
export function Demos({ replay, playback }: { replay: Replay; playback: Playback }) {
  const pool = useMemo(() => makeBlasts(3, 9), [])
  const color = useMemo(() => new Color("#ffb347").multiplyScalar(3.4), [])

  useFrame(() => {
    const active = replay.demos.filter((demo) => playback.time >= demo.time && playback.time - demo.time < DEMO_TIME)
    pool.forEach((blast, index) => {
      const demo = active[index]
      blast.sphere.visible = blast.ring.visible = !!demo
      if (!demo) return
      const age = (playback.time - demo.time) / DEMO_TIME
      const victim = replay.cars.find((car) => car.name === demo.victim)
      let at = false
      if (victim) at = lastPresentCar(victim, replay.times, demo.time, origin)
      if (!at) {
        const attacker = replay.cars.find((car) => car.name === demo.attacker)
        if (attacker) at = lastPresentCar(attacker, replay.times, demo.time, origin)
      }
      if (!at) {
        blast.sphere.visible = blast.ring.visible = false
        return
      }
      origin.y += 0.32
      const out = 1 - Math.pow(1 - age, 3)
      blast.sphere.position.copy(origin)
      blast.sphere.scale.setScalar(0.35 + 1.5 * out)
      blast.material.uniforms.uColor.value.copy(color)
      blast.material.uniforms.uOpacity.value = Math.pow(1 - age, 1.8)
      blast.ring.position.set(origin.x, 0.035, origin.z)
      blast.ring.scale.setScalar(0.5 + 3.0 * out)
      blast.ringMaterial.color.copy(color)
      blast.ringMaterial.opacity = Math.pow(1 - age, 2) * 0.85
    })
  })

  return (
    <group>
      {pool.map((blast, index) => (
        <group key={index}>
          <primitive object={blast.sphere} />
          <primitive object={blast.ring} />
        </group>
      ))}
    </group>
  )
}

/** Goals: a team-coloured blast at the ball's last place in the net and a shockwave across the pitch. */
export function GoalExplosions({ replay, playback }: { replay: Replay; playback: Playback }) {
  const pool = useMemo(() => makeBlasts(2, 14), [])
  const colors = useMemo(() => TEAMS.map((team) => new Color(team.color).multiplyScalar(3.4)), [])

  useFrame(() => {
    const active = replay.goals.filter((goal) => playback.time >= goal.time && playback.time - goal.time < GOAL_TIME)
    pool.forEach((blast, index) => {
      const goal = active[index]
      blast.sphere.visible = blast.ring.visible = !!goal
      if (!goal) return
      const age = (playback.time - goal.time) / GOAL_TIME
      const out = 1 - Math.pow(1 - age, 3)
      goalPoint(replay, goal, goalOrigin)
      goalOrigin.y += 0.4
      const color = colors[goal.team]
      blast.sphere.position.copy(goalOrigin)
      blast.sphere.scale.setScalar(0.55 + 2.7 * out)
      blast.material.uniforms.uColor.value.copy(color)
      blast.material.uniforms.uOpacity.value = Math.pow(1 - age, 1.5)
      blast.ring.position.set(goalOrigin.x, 0.035, goalOrigin.z)
      blast.ring.scale.setScalar(1.0 + 5.8 * out)
      blast.ringMaterial.color.copy(color)
      blast.ringMaterial.opacity = Math.pow(1 - age, 1.7) * 0.9
    })
  })

  return (
    <group>
      {pool.map((blast, index) => (
        <group key={index}>
          <primitive object={blast.sphere} />
          <primitive object={blast.ring} />
        </group>
      ))}
    </group>
  )
}

/* -------------------------------------------------------------------------- */
/* sparks: touches, demolitions and goals                                      */
/* -------------------------------------------------------------------------- */

const SPARK_POOL = 12
const SPARKS_PER = 36
const SPARK_TOTAL = SPARK_POOL * SPARKS_PER
const BALL_RADIUS_EFFECT = 0.9125

interface Burst {
  time: number
  duration: number
  origin: Vector3
  color: Color
  count: number
  kick: Vector3
}

const SPARK_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (320.0 / max(0.1, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`
const SPARK_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    gl_FragColor = vec4(vColor * (1.0 + 1.8 * a), a * vAlpha);
  }
`

interface Bounce {
  time: number
  point: [number, number, number]
  kick: [number, number, number]
  strength: number
}

/** The ball's bounces off the arena (floor, walls, ceiling), found once from its recorded velocity jumps. */
function ballBounces(replay: Replay): Bounce[] {
  const list: Bounce[] = []
  const { times, ball } = replay
  const contacts = replay.contacts ?? []
  const pos = ball.drawn ?? ball.pos
  let ci = 0
  for (let i = 0; i + 1 < times.length; i++) {
    if (!ball.present[i] || !ball.present[i + 1]) continue
    const dt = times[i + 1] - times[i]
    if (dt <= 0 || dt > 0.2) continue
    const dx = ball.vel[i * 3 + 3] - ball.vel[i * 3]
    const dy = ball.vel[i * 3 + 4] - ball.vel[i * 3 + 1] + 6.5 * dt
    const dz = ball.vel[i * 3 + 5] - ball.vel[i * 3 + 2]
    const kick = Math.hypot(dx, dy, dz)
    if (kick < 4.5) continue
    const t = times[i]
    while (ci < contacts.length && contacts[ci].time < t - 0.08) ci++
    if (ci < contacts.length && Math.abs(contacts[ci].time - t) < 0.09) continue
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    const nearFloor = y < BALL_RADIUS_EFFECT + 0.3
    const nearWall = Math.abs(x) > 39.6 || Math.abs(z) > 49.6 || y > 19.0
    if (!nearFloor && !nearWall) continue
    let kx = dx, ky = dy, kz = dz
    const inv = 1 / kick
    kx *= inv
    ky *= inv
    kz *= inv
    let px = x - kx * BALL_RADIUS_EFFECT
    let py = y - ky * BALL_RADIUS_EFFECT
    let pz = z - kz * BALL_RADIUS_EFFECT
    if (nearFloor && py < 0.03) py = 0.03
    px = Math.max(-40.9, Math.min(40.9, px))
    pz = Math.max(-50.9, Math.min(50.9, pz))
    py = Math.min(20.3, py)
    list.push({ time: t, point: [px, py, pz], kick: [dx, dy, dz], strength: Math.min(1, kick / 24) })
  }
  return list
}

/**
 * Short-lived sparks at ball touches and bigger bursts for demolitions and
 * goals. One points cloud, positions evaluated from the playhead, so a paused
 * or scrubbed frame is always the same.
 */
export function Sparks({ replay, playback }: { replay: Replay; playback: Playback }) {
  const points = useMemo(() => {
    const geometry = new BufferGeometry()
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(SPARK_TOTAL * 3), 3))
    geometry.setAttribute("aColor", new BufferAttribute(new Float32Array(SPARK_TOTAL * 3), 3))
    geometry.setAttribute("aSize", new BufferAttribute(new Float32Array(SPARK_TOTAL), 1))
    geometry.setAttribute("aAlpha", new BufferAttribute(new Float32Array(SPARK_TOTAL), 1))
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: SPARK_VERTEX,
      fragmentShader: SPARK_FRAGMENT,
    })
    return { geometry, material }
  }, [])
  const ref = useRef<Points>(null)

  const bursts = useMemo(() => {
    const white = new Color("#dfeaff").multiplyScalar(2.4)
    const bounceColor = new Color("#bcd6ff").multiplyScalar(2.0)
    const demo = new Color("#ffb347").multiplyScalar(3)
    const teams = TEAMS.map((team) => new Color(team.color).multiplyScalar(2.6))
    return { white, bounceColor, demo, teams }
  }, [])
  const bounces = useMemo(() => ballBounces(replay), [replay])

  useFrame(() => {
    const cloud = ref.current
    if (!cloud) return
    const time = playback.time
    const active: Burst[] = []
    // Ball touches.
    for (const contact of replay.contacts ?? []) {
      const age = time - contact.time
      if (age < 0 || age > 0.3) continue
      const strength = Math.min(1, Math.max(0.15, (ballSpeedAt(replay, contact.time) - 4) / 24))
      active.push({
        time: contact.time,
        duration: 0.3,
        origin: new Vector3(contact.point[0], contact.point[1], contact.point[2]),
        color: bursts.white,
        count: Math.round(6 + 10 * strength),
        kick: new Vector3(contact.normal[0], contact.normal[1], contact.normal[2]).multiplyScalar(2.5 + 5 * strength),
      })
    }
    // Ball bounces off the floor, walls and ceiling.
    for (const bounce of bounces) {
      const age = time - bounce.time
      if (age < 0 || age > 0.3) continue
      active.push({
        time: bounce.time,
        duration: 0.3,
        origin: new Vector3(...bounce.point),
        color: bursts.bounceColor,
        count: Math.round(5 + 9 * bounce.strength),
        kick: new Vector3(...bounce.kick).normalize().multiplyScalar(1.8 + 3.6 * bounce.strength),
      })
    }
    // Demolitions.
    for (const demo of replay.demos) {
      const age = time - demo.time
      if (age < 0 || age > DEMO_TIME) continue
      const victim = replay.cars.find((car) => car.name === demo.victim)
      const at = victim && lastPresentCar(victim, replay.times, demo.time, origin)
      if (!at) continue
      active.push({
        time: demo.time,
        duration: DEMO_TIME,
        origin: origin.clone().add(new Vector3(0, 0.35, 0)),
        color: bursts.demo,
        count: 28,
        kick: new Vector3(0, 3, 0),
      })
    }
    // Goals.
    for (const goal of replay.goals) {
      const age = time - goal.time
      if (age < 0 || age > GOAL_TIME) continue
      goalPoint(replay, goal, goalOrigin)
      active.push({
        time: goal.time,
        duration: GOAL_TIME,
        origin: goalOrigin.clone().add(new Vector3(0, 0.4, 0)),
        color: bursts.teams[goal.team],
        count: 36,
        kick: new Vector3(0, 4, 0),
      })
    }
    const shown = active.sort((a, b) => b.time - a.time).slice(0, SPARK_POOL)

    const pos = points.geometry.attributes.position as BufferAttribute
    const col = points.geometry.attributes.aColor as BufferAttribute
    const size = points.geometry.attributes.aSize as BufferAttribute
    const alpha = points.geometry.attributes.aAlpha as BufferAttribute
    pos.array.fill(0)
    col.array.fill(0)
    size.array.fill(0)
    alpha.array.fill(0)
    shown.forEach((burst, b) => {
      const age = time - burst.time
      const t = age
      const life = 1 - age / burst.duration
      for (let p = 0; p < SPARKS_PER; p++) {
        const i = b * SPARKS_PER + p
        if (p >= burst.count) continue
        const seed = b * 97.13 + burst.time * 13.7 + p * 7.31
        const theta = hash(seed) * Math.PI * 2
        const phi = Math.acos(2 * hash(seed + 1) - 1)
        const speed = 1.5 + 5 * hash(seed + 2)
        const dirX = Math.sin(phi) * Math.cos(theta)
        const dirY = Math.cos(phi) * 0.65 + 0.45
        const dirZ = Math.sin(phi) * Math.sin(theta)
        const drag = 0.9
        const travel = (1 - Math.exp(-drag * t)) / drag
        const x = burst.origin.x + burst.kick.x * travel + dirX * speed * travel
        const y = burst.origin.y + burst.kick.y * travel + dirY * speed * travel - 4.5 * t * t * 0.35
        const z = burst.origin.z + burst.kick.z * travel + dirZ * speed * travel
        pos.setXYZ(i, x, Math.max(0.04, y), z)
        col.setXYZ(i, burst.color.r, burst.color.g, burst.color.b)
        size.setX(i, (0.07 + 0.1 * hash(seed + 3)) * (0.45 + 0.55 * life))
        alpha.setX(i, Math.pow(life, 1.4))
      }
    })
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = alpha.needsUpdate = true
  })

  return <points ref={ref} geometry={points.geometry} material={points.material} frustumCulled={false} renderOrder={4} />
}

/* -------------------------------------------------------------------------- */
/* supersonic car trails                                                       */
/* -------------------------------------------------------------------------- */

const CAR_TRAIL = { seconds: 0.34, samples: 22 }
const CAR_SUPERSONIC = 23

const CAR_VERTEX = /* glsl */ `
  attribute float aAlpha;
  varying float vAlpha;
  varying vec2 vUv;
  void main() {
    vAlpha = aAlpha;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const CAR_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  varying vec2 vUv;
  void main() {
    float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
    float core = smoothstep(0.0, 0.5, edge);
    gl_FragColor = vec4(uColor * core * core, core * vAlpha);
  }
`

interface CarRibbon {
  mesh: Mesh
  geometry: BufferGeometry
  material: ShaderMaterial
  samples: Vector3[]
  speeds: Float32Array
}

function makeCarRibbon(color: Color): CarRibbon {
  const geometry = new BufferGeometry()
  const count = CAR_TRAIL.samples * 2
  const uv = new Float32Array(count * 2)
  for (let i = 0; i < CAR_TRAIL.samples; i++) {
    uv[i * 4] = 0
    uv[i * 4 + 1] = i / (CAR_TRAIL.samples - 1)
    uv[i * 4 + 2] = 1
    uv[i * 4 + 3] = i / (CAR_TRAIL.samples - 1)
  }
  const indices: number[] = []
  for (let i = 0; i + 1 < CAR_TRAIL.samples; i++) {
    const a = i * 2
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3))
  geometry.setAttribute("uv", new BufferAttribute(uv, 2))
  geometry.setAttribute("aAlpha", new BufferAttribute(new Float32Array(count), 1))
  geometry.setIndex(indices)
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uColor: { value: color } },
    vertexShader: CAR_VERTEX,
    fragmentShader: CAR_FRAGMENT,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return {
    mesh,
    geometry,
    material,
    samples: Array.from({ length: CAR_TRAIL.samples }, () => new Vector3()),
    speeds: new Float32Array(CAR_TRAIL.samples),
  }
}

const trailPoint = new Vector3()
const trailQuat = new Quaternion()
const ribbonCam = new Vector3()
const ribbonTangent = new Vector3()
const ribbonToward = new Vector3()
const ribbonSide = new Vector3()

/** A bright team-coloured slipstream behind each car when it goes supersonic. */
export function CarTrails({ replay, playback }: { replay: Replay; playback: Playback }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const ribbons = useMemo(
    () => replay.cars.map((car) => makeCarRibbon(new Color(TEAMS[car.team].color).lerp(new Color("#ffffff"), 0.45).multiplyScalar(2.2))),
    [replay.cars],
  )
  // Attach materials to meshes by ref through JSX primitives.
  const refs = useRef<(Mesh | null)[]>([])

  useFrame(() => {
    camera.getWorldPosition(ribbonCam)
    replay.cars.forEach((car, index) => {
      const ribbon = ribbons[index]
      const mesh = refs.current[index]
      if (!ribbon || !mesh) return
      const { times } = replay
      let visible = false
      let last = trailPoint
      for (let i = 0; i < CAR_TRAIL.samples; i++) {
        const u = i / (CAR_TRAIL.samples - 1)
        const time = playback.time - CAR_TRAIL.seconds * (1 - u)
        const moment = momentAt(times, time)
        if (poseAt(car, times, moment, trailPoint, trailQuat)) last = trailPoint
        ribbon.samples[i].copy(last)
        const frame = Math.max(0, Math.min(car.vel.length / 3 - 1, moment.frame))
        const speed = Math.hypot(car.vel[frame * 3], car.vel[frame * 3 + 1], car.vel[frame * 3 + 2])
        ribbon.speeds[i] = speed
        if (i === CAR_TRAIL.samples - 1 && speed > CAR_SUPERSONIC) visible = true
      }
      mesh.visible = visible
      if (!visible) return
      const pos = ribbon.geometry.attributes.position as BufferAttribute
      const alpha = ribbon.geometry.attributes.aAlpha as BufferAttribute
      for (let i = 0; i < CAR_TRAIL.samples; i++) {
        const u = i / (CAR_TRAIL.samples - 1)
        const strength = Math.min(1, Math.max(0, (ribbon.speeds[i] - CAR_SUPERSONIC) / 5 + 0.35))
        const prev = ribbon.samples[i > 0 ? i - 1 : 0]
        const next = ribbon.samples[i + 1 < CAR_TRAIL.samples ? i + 1 : CAR_TRAIL.samples - 1]
        ribbonTangent.subVectors(next, prev)
        ribbon.samples[i].y += 0.3
        ribbonToward.copy(ribbon.samples[i]).sub(ribbonCam)
        ribbonSide.crossVectors(ribbonTangent, ribbonToward).normalize()
        const width = 0.07 + 0.14 * strength
        ribbonSide.multiplyScalar(width * (0.25 + 0.75 * u) * strength)
        ribbon.samples[i].addScaledVector(ribbonSide, -1).toArray(pos.array, i * 6)
        ribbon.samples[i].addScaledVector(ribbonSide, 2).toArray(pos.array, i * 6 + 3)
        ribbon.samples[i].addScaledVector(ribbonSide, -1)
        ribbon.samples[i].y -= 0.3
        const a = Math.pow(u, 1.6) * strength * 0.45
        alpha.setX(i * 2, a)
        alpha.setX(i * 2 + 1, a)
      }
      pos.needsUpdate = true
      alpha.needsUpdate = true
    })
  })

  return (
    <group>
      {ribbons.map((ribbon, index) => (
        <mesh
          key={index}
          ref={(mesh) => void (refs.current[index] = mesh)}
          geometry={ribbon.geometry}
          material={ribbon.material}
          frustumCulled={false}
          renderOrder={2}
        />
      ))}
    </group>
  )
}
