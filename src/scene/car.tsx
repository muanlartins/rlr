import { useGLTF, useTexture } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useMemo, useRef } from "react"
import { Box3, Color, Group, MathUtils, MeshPhysicalMaterial, MeshStandardMaterial, NoColorSpace, Vector3, type Mesh, type Object3D, type Texture } from "three"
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
/** Paint masks from the game: red is the primary paint, blue the secondary. */
const MASKS: Record<Body, string> = {
  octane: `${import.meta.env.BASE_URL}models/octane_mask.webp`,
  fennec: `${import.meta.env.BASE_URL}models/fennec_mask.webp`,
}

/**
 * Where the model sits on the replay's car position (the centre of mass):
 * the game's meshes are already in metres at the game's scale, so they only
 * need centring on the Octane hitbox (shared by the Fennec, centred 0.14 m
 * ahead of the centre of mass) and resting its wheels 0.17 m below it.
 */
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
  const masks = useTexture([MASKS.octane, MASKS.fennec])
  useMemo(() => {
    for (const mask of masks) {
      mask.flipY = false
      mask.colorSpace = NoColorSpace
      mask.needsUpdate = true
    }
  }, [masks])
  return useMemo(() => build(scene, team, MASKS[body] === MASKS.octane ? masks[0] : masks[1]), [scene, team, masks])
}

/**
 * A copy of the car model for one player: scaled and placed on the car's
 * centre of mass, painted in the team colour, with each wheel hung on a
 * steering pivot and a spinning one.
 */
function build(scene: Object3D, team: 0 | 1, mask: Texture) {
  const car = scene.clone(true)
  const box = new Box3().setFromObject(car)
  const centre = box.getCenter(new Vector3())
  const model = new Group()
  model.position.set(AHEAD - centre.x, -RIDE - box.min.y, -centre.z)
  model.add(car)

  const primary = new Color(TEAMS[team].color)
  const secondary = new Color(TEAMS[team].deep)
  car.traverse((part) => {
    const mesh = part as Mesh
    if (!mesh.isMesh) return
    const source = mesh.material as MeshStandardMaterial
    const painted = /Body_/.test(source.name) && Boolean(source.map)
    // Painted bodies use a physical material for the clear coat of car paint over the diffuse/paint base.
    let material: MeshStandardMaterial = source.clone()
    if (painted) {
      const physical = new MeshPhysicalMaterial()
      MeshStandardMaterial.prototype.copy.call(physical, source)
      physical.name = source.name
      material = physical
    }
    if (painted) {
      // The body's diffuse is a white/grey shading map: the game's mask says which panels take the
      // team paint (red), the glass (blue: the diffuse there is black, so keep it dark) and accents (green).
      const uniforms = { uMask: { value: mask }, uPrimary: { value: primary }, uSecondary: { value: secondary } }
      material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D uMask;\nuniform vec3 uPrimary;\nuniform vec3 uSecondary;\nfloat rlrGlass = 0.0;")
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            vec3 paintMask = texture2D(uMask, vMapUv).rgb;
            float primaryW = smoothstep(0.25, 0.7, paintMask.r);
            float glassW = smoothstep(0.25, 0.7, paintMask.b) * (1.0 - primaryW);
            float accentW = smoothstep(0.45, 0.85, paintMask.g) * primaryW;
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 paint = mix(uPrimary, uSecondary, accentW);
            vec3 painted = paint * lum * 1.15;
            diffuseColor.rgb = mix(diffuseColor.rgb, painted, primaryW);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.02), glassW);
            rlrGlass = glassW;`,
          )
          // Glass is a dark dielectric mirror: smooth, non-metallic, so the sky and stadium reflect off it.
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.045, rlrGlass);")
          .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, rlrGlass);")
      }
      material.customProgramCacheKey = () => "rlr-painted-body"
      material.color.set("#ffffff")
      // Glossy paint finish: a tinted metallic base under a sharp clear coat so the sky and sun glint off the paint.
      material.metalness = 0.28
      material.roughness = 0.38
      const physical = material as MeshPhysicalMaterial
      physical.clearcoat = 1
      physical.clearcoatRoughness = 0.045
      material.envMapIntensity = 2.6
    } else if (/Chassis/.test(material.name)) {
      material.envMapIntensity = 2.4
      if (material.emissiveMap) material.emissiveIntensity = 1.6
    } else if (/PlasticLens/.test(material.name)) {
      // The Fennec's headlight lenses glow cool white like the game's.
      material.emissive.setRGB(0.55, 0.68, 0.9)
      material.emissiveIntensity = 1.1
      material.roughness = 0.12
      material.envMapIntensity = 2.0
    } else if (/Wheel/.test(material.name)) {
      // The stock wheel diffuse (OEM_D) is very dark: lift it so the rims read as metal and the tyre as rubber.
      material.color.setRGB(7.5, 7.5, 7.8)
      material.metalness = 0.45
      material.roughness = 0.38
      material.envMapIntensity = 2.2
    } else {
      material.envMapIntensity = Math.max(material.envMapIntensity, 1.8)
    }
    mesh.material = material
    mesh.castShadow = true
  })

  return { model, wheels: mountWheels(model) }
}

for (const url of Object.values(MODELS)) useGLTF.preload(url)
for (const url of Object.values(MASKS)) useTexture.preload(url)
