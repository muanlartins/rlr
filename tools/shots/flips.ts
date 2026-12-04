/**
 * Which flip hits a floor ball hardest below supersonic: front, diagonal or
 * side, each at its best hop, timing and line, against no flip; scored as the
 * mean over the flip ±2 ticks.
 *
 *   node_modules/.bin/jiti tools/shots/flips.ts [speed…]
 */
import { BASE, setup, approach, type Shot } from "./shot"
import { run, describe } from "./optimize"

await setup()
const speeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [700, 1000, 1400, 1700, 2000, 2300]
const FLIPS: [string, Partial<Shot>][] = [
  ["sem flip (pulinho)", {}],
  ["frontal", { flipFwd: 1, flipSide: 0 }],
  ["diagonal", { flipFwd: 1, flipSide: 1 }],
  ["lateral", { flipFwd: 0, flipSide: 1 }],
]
for (const speed of speeds) {
  const t = approach({ ...BASE, speed }).ticks
  console.log(`\n## ${speed} uu/s ${speed > 1410 ? "(com boost)" : "(sem boost)"}`)
  for (const [name, flip] of FLIPS) {
    const flipping = "flipFwd" in flip
    const { best } = run({
      name,
      base: { speed, boost: speed > 1410, ...flip },
      ranges: { dy: [-130, 130, 4], jumpTick: [t - 90, t - 1, 1], jumpHold: [1, 24, 1], ...(flipping ? { flipTick: [t - 70, t + 5, 1] } : {}) },
      robust: flipping,
    }, 2500)
    console.log(`${name.padEnd(20)} ${Math.round(best.score * 0.036)} km/h | ${describe(best)} | toque ${best.result.tick}`)
  }
}
