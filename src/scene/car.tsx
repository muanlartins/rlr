import { useGLTF } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import { Box3, Group, MathUtils, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from "three"
import type { Body, Car as CarData, Replay } from "../replay/model"
import { BOOSTING } from "../replay/model"
import { momentAt, poseAt, type Moment } from "../replay/sample"
import type { Playback } from "../playback"
import { Exhaust, fire, type ExhaustMesh } from "./exhaust"
import { mountWheels, turnWheels, wheelTravel } from "./wheels"
import { TEAMS } from "./field"
import { Hitbox } from "./touches"

const MODELS: Record<Body, string> = {
  octane: `${import.meta.env.BASE_URL}models/octane.glb`,
  fennec: `${import.meta.env.BASE_URL}models/fennec.glb`,
}

/**
 * Where the model sits on the replay's car position (the centre of mass):
 * the Octane hitbox (which the Fennec shares) is 1.18 m long and centred
 * 0.14 m ahead of it, and its wheels touch the floor 0.17 m below it.
 */
const LENGTH = 1.18
const AHEAD = 0.1388
export const RIDE = 0.1701
const velocity = new Vector3()

/**
 * A player's car: its body painted in the team colour, wheels that roll and steer, and a boost flame; with its real
 * hitbox drawn around it when `hitbox` (`index` is its place in the replay's cars, for its touches).
 */
export function Car({ car, index, replay, playback, hitbox = false }: { car: CarData; index: number; replay: Replay; playback: Playback; hitbox?: boolean }) {
  const { model, wheels } = useCarModel(car.body, car.team)
  const root = useRef<Group>(null)
  const exhaust = useRef<ExhaustMesh>(null)
  const roll = useReplayWheels(car, replay, wheels)

  useFrame(() => {
    const group = root.current
    if (!group) return
    const moment = momentAt(replay.times, playback.time)
    group.visible = poseAt(car, replay.times, moment, group.position, group.quaternion)
    if (!group.visible) return
    const { frame } = moment
    roll(moment)
    fire(exhaust.current, (car.flags[frame] & BOOSTING) !== 0, playback.time, velocity.fromArray(car.vel, frame * 3).length())
  })

  return (
    <group ref={root}>
      <primitive object={model} />
      <Exhaust ref={exhaust} body={car.body} />
      {hitbox && <Hitbox replay={replay} playback={playback} car={index} />}
    </group>
  )
}

export function useReplayWheels(car: CarData, replay: Replay, wheels: ReturnType<typeof mountWheels>) {
  const travel = useMemo(() => wheelTravel(car, replay.times), [car, replay.times])

  return (moment: Moment) => {
    const { frame, alpha } = moment
    const next = car.present[frame + 1] && replay.times[frame + 1] - replay.times[frame] < 0.5 ? frame + 1 : frame
    turnWheels(wheels, MathUtils.lerp(travel[frame], travel[next], alpha), MathUtils.lerp(car.steer[frame], car.steer[next], alpha))
  }
}

/** A copy of a body's model of its own, painted for `team`, its wheels free to turn. */
export function useCarModel(body: Body, team: 0 | 1) {
  const { scene } = useGLTF(MODELS[body])
  return useMemo(() => build(scene, team), [scene, team])
}

/**
 * A copy of the car model for one player: scaled and placed on the car's
 * centre of mass, painted in the team colour, with each wheel hung on a
 * steering pivot and a spinning one.
 */
function build(scene: Object3D, team: 0 | 1) {
  const car = scene.clone(true)
  const box = new Box3().setFromObject(car)
  const size = box.getSize(new Vector3())
  const centre = box.getCenter(new Vector3())
  const scale = LENGTH / size.x
  const model = new Group()
  model.scale.setScalar(scale)
  model.position.set(AHEAD - centre.x * scale, -RIDE - box.min.y * scale, -centre.z * scale)
  model.add(car)

  car.traverse((part) => {
    const mesh = part as Mesh
    if (!mesh.isMesh) return
    const material = (mesh.material as MeshStandardMaterial).clone()
    if (/Body/.test(material.name)) material.color.set(TEAMS[team].color)
    if (material.name === "Paint") material.color.set(TEAMS[team].deep)
    mesh.material = material
    mesh.castShadow = true
  })

  return { model, wheels: mountWheels(model) }
}

for (const url of Object.values(MODELS)) useGLTF.preload(url)
