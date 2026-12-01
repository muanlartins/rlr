/**
 * The quickest keys to each destination (`src/rotation/destinations.ts`),
 * without air roll and with it, on `src/rotation/air.ts` (held to the wasm by
 * `check.ts`).
 *
 *   node_modules/.bin/jiti tools/rotation/recipes.ts search <id> plain|roll   → out/<id>-<way>.json
 *   node_modules/.bin/jiti tools/rotation/recipes.ts build                    → src/rotation/recipes.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { level } from "../../src/rotation/air"
import { DESTINATIONS } from "../../src/rotation/destinations"
import { combos, quickest } from "../../src/rotation/plan"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const OUT = here("out")
const WAYS = ["plain", "roll"] as const

const [command, id, way] = process.argv.slice(2)
if (command === "search") {
  const destination = DESTINATIONS.find((d) => d.id === id)
  if (!destination || !WAYS.includes(way as (typeof WAYS)[number])) throw new Error(`no destination ${id} or way ${way}`)
  const started = performance.now()
  const found = quickest(level(), destination.target, combos(way === "roll"))
  mkdirSync(OUT, { recursive: true })
  writeFileSync(`${OUT}/${id}-${way}.json`, JSON.stringify(found))
  const keys = found.plan.map((x) => `${JSON.stringify(x.turn)}×${x.ticks}`).join(" → ")
  console.log(`${id} ${way}: ${Math.round((found.arrive * 1000) / 120)} ms  ${keys}  (${Math.round((performance.now() - started) / 1000)} s)`)
} else if (command === "build") {
  const lines = DESTINATIONS.map((d) => {
    const ways = WAYS.map((w) => {
      const found = JSON.parse(readFileSync(`${OUT}/${d.id}-${w}.json`, "utf8"))
      const plan = found.plan.map((x: { turn: { pitch: number; yaw: number; roll: number }; ticks: number }) => `[${x.turn.pitch}, ${x.turn.yaw}, ${x.turn.roll}, ${x.ticks}]`)
      return `${w}: { arrive: ${found.arrive}, plan: [${plan.join(", ")}] }`
    })
    return `  "${d.id}": { ${ways.join(", ")} },`
  })
  const file = `/**
 * Written by \`pnpm rotations\` (tools/rotation): the quickest keys found to
 * each destination, without air roll (plain) and with it. A plan's holds are
 * [pitch, yaw, roll, ticks], one after another, then every key let go;
 * \`arrive\` is the tick it's there to stay.
 */
export interface Recipe {
  arrive: number
  plan: [number, number, number, number][]
}

export const RECIPES: Record<string, { plain: Recipe; roll: Recipe }> = {
${lines.join("\n")}
}
`
  writeFileSync(here("../../src/rotation/recipes.ts"), file)
  console.log("wrote src/rotation/recipes.ts")
} else throw new Error("search <id> plain|roll, or build")
