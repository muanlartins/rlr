/** The flip's timing against the touch: the ball's speed for a flip pressed k ticks before the car would touch it. */
import { BASE, type Shot, setup, shoot } from "./shot"
await setup()
const cases: [string, Partial<Shot>][] = [
  ["chão 2300, bola parada no chão, flip frontal", { speed: 2300, boost: true, jumpTick: 37, jumpHold: 6 }],
  ["chão 1400 sem boost, bola no chão, flip frontal", { speed: 1400, boost: false, jumpTick: 90, jumpHold: 6 }],
]
for (const [name, c] of cases) {
  const touch = shoot({ ...BASE, ...c }).tick
  console.log(`\n## ${name} (sem flip toca no tick ${touch}, ${Math.round(shoot({ ...BASE, ...c }).kmh)} km/h)`)
  for (let k = 40; k >= -2; k -= k > 12 ? 4 : 1) {
    const r = shoot({ ...BASE, ...c, flipTick: touch - k })
    console.log(`${String(k).padStart(3)} ticks (${Math.round(k / 0.12)} ms) antes: ${Math.round(r.kmh)} km/h ${r.region} carro ${Math.round(r.carSpeed)} giro ${r.spin.toFixed(1)} ponto ${Math.round(r.pointSpeed)} toque ${r.tick} sai ${r.up.toFixed(0)}° cima`)
  }
}
