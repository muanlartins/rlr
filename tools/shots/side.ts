/** The 2300 hop at a ball on the floor (the nose's low edge level with it), the ball further and further to the side. */
import { BASE, setup, shoot } from "./shot"
await setup()
for (const dy of [0, 20, 40, 60, 80, 100]) {
  const r = shoot({ ...BASE, speed: 2300, jumpTick: 38, jumpHold: 6, dy })
  const d = shoot({ ...BASE, speed: 2300, dy })
  console.log(`bola ${dy} uu pro lado: pulinho ${Math.round(r.kmh)} km/h (${r.region}, sai ${r.right.toFixed(0)}°) | dirigindo ${Math.round(d.kmh)} km/h (${d.region}, sai ${d.right.toFixed(0)}°, ${d.up.toFixed(0)}° pra cima)`)
}
