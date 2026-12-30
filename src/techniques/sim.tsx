import { useFrame } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import { Vector3, type Group } from "three"
import { BOOSTING, DEMOLISHED, type Sim, TICK_RATE } from "../physics/sim"
import type { Body } from "../replay/model"
import { useCarModel } from "../scene/car"
import { Exhaust, fire, type ExhaustMesh } from "../scene/exhaust"
import { forwardSpeed, turnWheels } from "../scene/wheels"

/** A car as the physics has it: its model in its team's paint, wheels turning, the flame while it boosts. */
export function SimCar({ sim, index, body, team, steer, alpha }: { sim: Sim; index: number; body: Body; team: 0 | 1; steer: () => number; alpha: () => number }) {
  const { model, wheels } = useCarModel(body, team)
  const root = useRef<Group>(null)
  const exhaust = useRef<ExhaustMesh>(null)
  const travel = useRef({ metres: 0, time: 0 })
  const speed = useMemo(() => new Vector3(), [])

  useFrame(() => {
    const group = root.current
    if (!group) return
    const fraction = alpha()
    sim.car(index, fraction, group.position, group.quaternion)
    const flags = sim.carFlags(index)
    group.visible = !(flags & DEMOLISHED) && Math.abs(group.position.x) < 50 && Math.abs(group.position.z) < 61
    const time = (sim.tick + fraction) / TICK_RATE
    const elapsed = time - travel.current.time
    travel.current.time = time
    if (!group.visible) return
    sim.carVelocity(index, speed)
    if (elapsed > 0 && elapsed <= 0.11) travel.current.metres += forwardSpeed(group.quaternion, speed) * elapsed
    turnWheels(wheels, travel.current.metres, steer())
    fire(exhaust.current, (flags & BOOSTING) !== 0, time, speed.length())
  })

  return (
    <group ref={root}>
      <primitive object={model} />
      <Exhaust ref={exhaust} body={body} />
    </group>
  )
}
