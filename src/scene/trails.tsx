import { useFrame } from "@react-three/fiber"
import { useMemo } from "react"
import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshBasicMaterial, Quaternion, Vector3 } from "three"
import type { Playback } from "../playback"
import type { Replay, Track } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { TEAMS } from "./field"

/** How far back a trail goes, in seconds, and how often it's sampled. */
const SECONDS = 4
const STEP = 1 / 30
const SAMPLES = Math.round(SECONDS / STEP) + 1

const here = new Vector3()
const ignored = new Quaternion()
const side = new Vector3()
const along = new Vector3()

/**
 * Where each car and the ball have been in the last few seconds, as ribbons flat to the sky that taper and fade towards
 * the past: seen from above, who rotated where.
 */
export function Trails({ replay, playback }: { replay: Replay; playback: Playback }) {
  const ribbons = useMemo(
    () => [
      ...replay.cars.map((car) => ribbon(car, TEAMS[car.team].color, 1.4)),
      ribbon(replay.ball, "#f4f5f7", 1.1),
    ],
    [replay],
  )
  useFrame(() => {
    for (const each of ribbons) update(each, replay, playback.time)
  })
  return (
    <>
      {ribbons.map((each, index) => (
        <mesh key={index} geometry={each.geometry} material={each.material} renderOrder={2} frustumCulled={false} />
      ))}
    </>
  )
}

interface Ribbon {
  track: Track
  width: number
  geometry: BufferGeometry
  material: MeshBasicMaterial
  points: Vector3[]
  seen: boolean[]
}

function ribbon(track: Track, color: string, width: number): Ribbon {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(SAMPLES * 2 * 3), 3))
  // RGBA per vertex: the colour, fading out towards the oldest end.
  const rgba = new Float32Array(SAMPLES * 2 * 4)
  const c = new Color(color)
  for (let i = 0; i < SAMPLES; i++) {
    const age = 1 - i / (SAMPLES - 1)
    for (const k of [0, 1]) rgba.set([c.r, c.g, c.b, 0.85 * (1 - age) ** 1.4], (i * 2 + k) * 4)
  }
  geometry.setAttribute("color", new BufferAttribute(rgba, 4))
  const index: number[] = []
  for (let i = 0; i < SAMPLES - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  geometry.setIndex(index)
  const material = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide })
  return { track, width, geometry, material, points: Array.from({ length: SAMPLES }, () => new Vector3()), seen: Array(SAMPLES).fill(false) }
}

function update(r: Ribbon, replay: Replay, time: number) {
  // sample i = time - SECONDS + i·STEP; the newest last
  for (let i = 0; i < SAMPLES; i++) {
    const t = time - SECONDS + i * STEP
    r.seen[i] = t >= replay.times[0] && poseAt(r.track, replay.times, momentAt(replay.times, t), here, ignored)
    if (r.seen[i]) r.points[i].copy(here)
  }
  // A stretch with no data (a demo, a goal's reset) or a jump (the car put back for a kickoff) breaks the ribbon.
  for (let i = 1; i < SAMPLES; i++) if (r.seen[i] && r.seen[i - 1] && r.points[i].distanceToSquared(r.points[i - 1]) > 25) r.seen[i - 1] = false
  const position = r.geometry.getAttribute("position") as BufferAttribute
  const newest = SAMPLES - 1
  for (let i = 0; i < SAMPLES; i++) {
    const p = r.points[i]
    if (!r.seen[i]) {
      // collapse onto the next seen point, so nothing is drawn here
      const j = r.seen.findIndex((s, k) => k > i && s)
      const q = j >= 0 ? r.points[j] : r.points[newest]
      position.setXYZ(i * 2, q.x, q.y, q.z)
      position.setXYZ(i * 2 + 1, q.x, q.y, q.z)
      continue
    }
    const a = r.points[Math.max(0, i - 1)]
    const b = r.points[Math.min(newest, i + 1)]
    along.subVectors(b, a).setY(0)
    if (along.lengthSq() < 1e-6) along.set(0, 0, 1)
    along.normalize()
    side.set(-along.z, 0, along.x).multiplyScalar((r.width / 2) * (0.25 + 0.75 * (i / newest)))
    // a hair over the pitch so it never fights with it
    const y = Math.max(p.y, 0.05) + 0.02
    const near = !r.seen[i - 1] || !r.seen[i + 1] ? 0 : 1
    position.setXYZ(i * 2, p.x + side.x * near, y, p.z + side.z * near)
    position.setXYZ(i * 2 + 1, p.x - side.x * near, y, p.z - side.z * near)
  }
  position.needsUpdate = true
  r.geometry.computeBoundingSphere()
}
