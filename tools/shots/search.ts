/**
 * The hardest shot for each situation: random tries, then walking each of the
 * best one parameter at a time while it helps. Also keeps the best per part of
 * the car touched, to see whether the corner really is where the power is.
 *
 *   node_modules/.bin/jiti tools/shots/search.ts [situation…]
 */
import { writeFileSync, mkdirSync } from "node:fs"
import { BASE, setup, approach } from "./shot"
import { type Situation, run, describe } from "./optimize"
import type { Shot } from "./shot"

const ROBUST = process.env.ROBUST === "1"

const KEYS: Partial<Shot>[] = [
  { flipFwd: 1, flipSide: 0 },
  { flipFwd: 1, flipSide: 1 },
  { flipFwd: 0, flipSide: 1 },
]

function situations(): Situation[] {
  const list: Situation[] = []
  for (const speed of [1400, 2300]) {
    const boost = speed > 1410
    const t = approach({ ...BASE, speed }).ticks
    const ta = approach({ ...BASE, mode: "ar", speed }).ticks
    for (const ballZ of [93.15, 200, 320]) {
      const b = { speed, boost, ballZ }
      const h = ballZ > 100 ? `${Math.round(ballZ)}` : "chao"
      if (ballZ < 100) list.push({ name: `chao-reto-${speed}-${h}`, base: b, ranges: { dy: [-130, 130, 4] } })
      list.push({
        name: `chao-pulo-${speed}-${h}`,
        base: b,
        ranges: { dy: [-130, 130, 4], jumpTick: [t - 70, t - 1, 1], jumpHold: [1, 24, 1], rotTick: [-1, t, 1], rotPitch: [-1, 1, 1] },
      })
      list.push({
        name: `chao-flip-${speed}-${h}`,
        base: b,
        ranges: { dy: [-130, 130, 4], jumpTick: [t - 70, t - 1, 1], jumpHold: [1, 24, 1], flipTick: [t - 60, t + 5, 1] },
        choices: KEYS,
      })
    }
    for (const dz of [0]) {
      const b = { mode: "ar" as const, speed, boost: false, ballZ: 700 }
      list.push({
        name: `ar-reto-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15] },
      })
      list.push({
        name: `ar-gira-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15], rotTick: [0, ta, 1], rotPitch: [-1, 1, 1], rotYaw: [-1, 1, 1] },
      })
      list.push({
        name: `ar-flip-${speed}`,
        base: b,
        ranges: { dy: [-130, 130, 4], dz: [-110, 110, 4], pitch0: [-90, 90, 5], yaw0: [-60, 60, 5], roll0: [-180, 180, 15], flipTick: [ta - 50, ta + 3, 1] },
        choices: KEYS,
      })
      void dz
    }
  }
  return list
}

await setup()
const wanted = process.argv.slice(2)
mkdirSync(new URL("./out/", import.meta.url), { recursive: true })
const fmt = describe
for (const s of situations()) {
  if (wanted.length && !wanted.some((w) => s.name.startsWith(w))) continue
  const started = performance.now()
  const { best, byRegion, count } = run({ ...s, robust: ROBUST })
  console.log(`\n## ${s.name}  (${count} chutes, ${((performance.now() - started) / 1000).toFixed(0)} s)`)
  console.log("melhor: " + fmt(best) + (ROBUST ? ` | média ±2 ticks ${Math.round(best.score * 0.036)} km/h` : ""))
  for (const t of byRegion.slice(0, 8)) console.log("  " + fmt(t))
  writeFileSync(new URL(`./out/${s.name}${ROBUST ? "-folga" : ""}.json`, import.meta.url), JSON.stringify({ best, byRegion }, null, 1))
}
