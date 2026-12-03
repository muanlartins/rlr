/** A ball coming at the car: the 2300 hop (nose's low edge) and the 1400 flip, against the ball's own speed. */
import { BASE, setup, shoot } from "./shot"
await setup()
for (const ballVel of [0, 500, 1000, 1500, 2000]) {
  const hop = shoot({ ...BASE, mode: "ar", speed: 2300, boost: false, ballZ: 700, ballVel })
  console.log(`bola vindo a ${ballVel} uu/s (${Math.round(ballVel * 0.036)} km/h): bico em linha a 2300 → ${Math.round(hop.kmh)} km/h`)
}
