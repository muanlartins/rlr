/** Air, nose first, no flip: the ball's speed by where on the car it's met, by how far the ball's centre is above (dz) and right of (dy) the car's centre of mass. */
import { BASE, setup, shoot } from "./shot"
await setup()
const speed = Number(process.env.SPEED ?? 2300)
for (const dz of [60, 40, 20, 0, -20, -40]) {
  const row: string[] = []
  for (const dy of [0, 30, 60, 90]) {
    const r = shoot({ ...BASE, mode: "ar", speed, boost: false, ballZ: 700, dy, dz })
    if (!r.touched) { row.push("      —      "); continue }
    row.push(`${String(Math.round(r.kmh)).padStart(3)} km/h ${r.region.padEnd(22)}`)
  }
  console.log(`dz ${String(dz).padStart(3)}: ${row.join(" | ")}`)
}
