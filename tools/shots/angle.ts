/**
 * A hard shot off the car's way: the ball has to leave `angle` degrees to the
 * right of where the car goes (a floor ball, the car arriving on the ground).
 * Each way of doing it at its best: only the line (hit the ball's side), a hop,
 * turning the nose (steering, with or without powerslide), a flip (any
 * direction), turning and flipping.
 *
 *   node_modules/.bin/jiti tools/shots/angle.ts <speed> <technique> [angle…]
 */
import { BASE, setup, approach, type Result } from "./shot"
import { run, describe, type Situation } from "./optimize"

await setup()
const speed = Number(process.argv[2] ?? 2300)
const technique = process.argv[3] ?? "linha"
const angles = process.argv.length > 4 ? process.argv.slice(4).map(Number) : [0, 15, 30, 45, 60, 75]
const t = approach({ ...BASE, speed }).ticks

/** Within 3° of the angle asked (and not lobbed): the speed; off it, less the further. */
const aimed = (angle: number) => (r: Result) => {
  const off = Math.abs(r.right - angle)
  const lob = Math.max(0, r.up - 30)
  const f = off <= 3 ? 1 : 0.6 * Math.max(0, 1 - (off - 3) / 40)
  return r.speed * f * (lob ? 0.5 : 1)
}

const hop = { jumpTick: [-1, t - 1, 1], jumpHold: [1, 24, 1] } as const
const turn = { steerTick: [t - 70, t, 1], steer: [-1, 1, 0.25] } as const
const flip = { flipTick: [t - 70, t + 5, 1], flipFwd: [-1, 1, 0.5], flipSide: [-1, 1, 0.5] } as const
const TECHNIQUES: Record<string, Omit<Situation, "name" | "score">> = {
  linha: { base: {}, ranges: { dy: [-150, 150, 2] } },
  pulo: { base: {}, ranges: { dy: [-150, 150, 2], ...hop } },
  vira: { base: {}, ranges: { dy: [-150, 150, 2], ...hop, ...turn }, choices: [{ slide: false }, { slide: true }] },
  flip: { base: {}, ranges: { dy: [-150, 150, 2], ...hop, ...flip }, robust: true },
  "vira-flip": { base: {}, ranges: { dy: [-150, 150, 2], ...hop, ...turn, ...flip }, choices: [{ slide: false }, { slide: true }], robust: true },
}
const tech = TECHNIQUES[technique]
for (const angle of angles) {
  const s: Situation = { ...tech, name: `${technique}-${angle}`, base: { ...tech.base, speed, boost: speed > 1410 }, score: aimed(angle) }
  const { best } = run(s, technique.includes("flip") ? 2500 : 4000)
  const ok = Math.abs(best.result.right - angle) <= 3
  console.log(`${String(angle).padStart(2)}° ${technique.padEnd(9)} ${ok ? Math.round(best.score * 0.036) + " km/h" : "não chega"} | ${describe(best)} | toque ${best.result.tick}`)
}
