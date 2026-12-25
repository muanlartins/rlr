import { BufferAttribute, BufferGeometry } from "three"
import { GOAL, HEIGHT, outline, postPaths, rampAt, STRIPS, TOP, type Sample } from "../physics/arena-mesh"

/**
 * The arena's walls as they're drawn, from the same outline and curves the physics drives on
 * (`physics/arena-mesh.ts`): the floor ramp, the walls with their rounded corners and the ceiling ramp. Built in
 * the game's units, handed out in scene space (metres, Y up) with UVs in metres along the surface, so a repeating
 * texture runs on across it without stretching.
 */

/** A point of a surface: where (uu, the game's x, y, z) and its UV (metres). */
interface Point {
  at: [number, number, number]
  u: number
  v: number
}

/** Rows of points (each row the same length) as a geometry, with an alpha per vertex from its height if asked. */
function surface(rows: Point[][], alpha?: (height: number) => number) {
  const count = rows.length * rows[0].length
  const positions = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const colors = alpha ? new Float32Array(count * 4) : undefined
  const width = rows[0].length
  rows.flat().forEach(({ at: [x, y, z], u, v }, i) => {
    positions.set([x / 100, z / 100, y / 100], i * 3)
    uvs.set([u, v], i * 2)
    colors?.set([1, 1, 1, alpha!(z / 100)], i * 4)
  })
  const indices: number[] = []
  const area = (a: number, b: number, c: number) => {
    const p = (k: number) => [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]]
    const [pa, pb, pc] = [p(a), p(b), p(c)]
    const e = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]
    const f = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]]
    return Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0])
  }
  const triangle = (a: number, b: number, c: number) => area(a, b, c) > 1e-6 && indices.push(a, b, c)
  for (let r = 0; r + 1 < rows.length; r++)
    for (let i = 0; i + 1 < width; i++) {
      const [a, b, c, d] = [r * width + i, r * width + i + 1, (r + 1) * width + i + 1, (r + 1) * width + i]
      triangle(a, b, c)
      triangle(a, c, d)
    }
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new BufferAttribute(positions, 3))
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2))
  if (colors) geometry.setAttribute("color", new BufferAttribute(colors, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** How far along a run of samples each one is, in metres. */
function along(samples: Sample[]) {
  let total = 0
  return samples.map((s, i) => {
    if (i) total += Math.hypot(s.x - samples[i - 1].x, s.y - samples[i - 1].y) / 100
    return total
  })
}

/** The floor ramp from the side strips (post to post) and round each post into the goal. */
function rampRows(path: Sample[]): Point[][] {
  const u = along(path)
  return Array.from({ length: STRIPS + 1 }, (_, k) =>
    path.map((s, i) => {
      const { out, up } = rampAt(s.ramp, k)
      return { at: [s.x + s.nx * out, s.y + s.ny * out, up], u: u[i], v: (s.ramp * (k / STRIPS) * (Math.PI / 2)) / 100 }
    }),
  )
}

/** The walls from the ramp's top (the crossbar over a goal's mouth) up, and the ceiling ramp, all round. */
function wallRows(loop: Sample[]): Point[][] {
  const ring = [...loop, loop[0]]
  const u = along(ring)
  const bottom = (s: Sample) => (s.mouth ? GOAL.height : s.ramp)
  const rows: Point[][] = [
    ring.map((s, i) => ({ at: [s.x, s.y, bottom(s)], u: u[i], v: bottom(s) / 100 })),
    ring.map((s, i) => ({ at: [s.x, s.y, HEIGHT - TOP], u: u[i], v: (HEIGHT - TOP) / 100 })),
  ]
  for (let k = 1; k <= STRIPS; k++) {
    const angle = (k / STRIPS) * (Math.PI / 2)
    const out = TOP * (1 - Math.cos(angle))
    const down = TOP * (1 - Math.sin(angle))
    rows.push(ring.map((s, i) => ({ at: [s.x + s.nx * out, s.y + s.ny * out, HEIGHT - down], u: u[i], v: (HEIGHT - TOP + TOP * angle) / 100 })))
  }
  return rows
}

export interface Shell {
  /** The floor ramps, each strip and each post's on its own. */
  ramps: BufferGeometry[]
  /** The walls and the ceiling ramp, with alpha by height. */
  walls: BufferGeometry
  /** The floor's edge where the walls stand, all round (goal mouths straight across), as scene [x, z]. */
  floor: [number, number][]
  /** Lines in scene space: the ramps' top edge (each side post to post), the ceiling ramp's start and its end. */
  lines: { rampTop: [number, number, number][][]; ceiling: [number, number, number][]; top: [number, number, number][] }
}

export function arenaShell(alpha: (height: number) => number): Shell {
  const { strips, loop } = outline()
  // Wind every ramp towards the pitch. A chase camera outside the glass can then see through the back.
  const posts = postPaths().map((path) => path[0].x * path[0].y < 0 ? path.reverse() : path)
  const scene = (x: number, y: number, z: number): [number, number, number] => [x / 100, z / 100, y / 100]
  const ring = [...loop, loop[0]]
  return {
    ramps: [...strips, ...posts].map((path) => surface(rampRows(path))),
    walls: surface(wallRows(loop), alpha),
    floor: loop.map((s) => [s.x / 100, s.y / 100]),
    lines: {
      rampTop: strips.map((strip) => strip.map((s) => scene(s.x, s.y, s.ramp))),
      ceiling: ring.map((s) => scene(s.x, s.y, HEIGHT - TOP)),
      top: ring.map((s) => scene(s.x + s.nx * TOP, s.y + s.ny * TOP, HEIGHT)),
    },
  }
}
