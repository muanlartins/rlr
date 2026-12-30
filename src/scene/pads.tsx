import { useGLTF } from "@react-three/drei"
import { useFrame, type ThreeEvent } from "@react-three/fiber"
import { useEffect, useMemo, useRef, type Ref } from "react"
import {
  AdditiveBlending, CanvasTexture, Sprite, SpriteMaterial, type Group, type Mesh, type MeshStandardMaterial, type Object3D,
} from "three"
import type { Playback } from "../playback"
import type { Pad, Replay } from "../replay/model"

const BOOST = "#ffb02e"
const MODEL = `${import.meta.env.BASE_URL}models/boost_pad.glb`

let mask: CanvasTexture | undefined

/** One shared mask: bright core, collector segments and a thin outer rim. */
function padMask() {
  if (mask) return mask
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 128
  const g = canvas.getContext("2d")!
  g.fillStyle = "#171717"
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = "#ffffff"
  for (const [radius, width, segments] of [[15, 30, 1], [44, 14, 6], [61, 4, 1]]) {
    g.lineWidth = width
    for (let i = 0; i < segments; i++) {
      const angle = 2 * Math.PI / segments
      g.beginPath()
      g.arc(64, 64, radius, i * angle, (i + 1) * angle - (segments === 1 ? 0 : 0.13))
      g.stroke()
    }
  }
  mask = new CanvasTexture(canvas)
  mask.anisotropy = 4
  return mask
}

/** Soft amber halo for the game pads (a gradient disc, drawn additively as a billboard). */
let halo: CanvasTexture | undefined
function padHalo() {
  if (halo) return halo
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 128
  const g = canvas.getContext("2d")!
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, "rgba(255, 214, 140, 0.95)")
  gradient.addColorStop(0.35, "rgba(255, 150, 46, 0.55)")
  gradient.addColorStop(1, "rgba(255, 120, 20, 0)")
  g.fillStyle = gradient
  g.fillRect(0, 0, 128, 128)
  halo = new CanvasTexture(canvas)
  return halo
}

/**
 * The game's pickup mask (`BoostPad_Large_D` / `BoostPad_Small_D`: amber glow zones, green plates, white-hot cores)
 * turned into a dark metal pad with an amber emissive circuit; `uOn` dims it while the pad is taken.
 */
function padMaterial(source: MeshStandardMaterial, uOn: { value: number }) {
  const material = source.clone()
  material.metalness = 0.55
  material.roughness = 0.42
  material.emissive.setRGB(0, 0, 0)
  material.envMapIntensity = 1.8
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOn = uOn
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uOn;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec3 padMask = texture2D(map, vMapUv).rgb;
        float padGreen = step(padMask.r, padMask.g) * (1.0 - smoothstep(0.25, 0.65, padMask.b));
        float padHot = smoothstep(0.0, 0.75, padMask.b);
        float padWarm = 1.0 - padGreen;
        diffuseColor.rgb = mix(vec3(0.075, 0.08, 0.09), vec3(0.035, 0.026, 0.02), padWarm);
        vec3 padTint = mix(vec3(1.0, 0.34, 0.045), vec3(1.0, 0.86, 0.52), padHot);
        totalEmissiveRadiance += padTint * padWarm * (1.6 + 3.4 * padHot) * uOn;`,
      )
  }
  material.customProgramCacheKey = () => "rlr-boost-pad"
  material.needsUpdate = true
  return material
}

interface PadRig {
  uOn: { value: number }
  halo: SpriteMaterial
}

/**
 * One of the game's pads at `at` ([x, z]): the large or small pickup mesh with its emissive mask and a soft amber
 * halo, dimmed while taken.
 */
function GamePad({ at, big, proto, register }: {
  at: [number, number]; big: boolean; proto: Object3D; register: (rig: PadRig | null) => void
}) {
  const rig = useMemo(() => {
    const node = proto.clone(true)
    const uOn = { value: 1 }
    node.traverse((child) => {
      const mesh = child as Mesh
      if (!mesh.isMesh) return
      const source = mesh.material as MeshStandardMaterial
      mesh.material = padMaterial(source, uOn)
    })
    const halo = new SpriteMaterial({ map: padHalo(), color: BOOST, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.22 })
    const sprite = new Sprite(halo)
    sprite.position.set(0, big ? 0.18 : 0.08, 0)
    sprite.scale.set(big ? 1.7 : 0.75, big ? 0.65 : 0.3, 1)
    return { node, sprite, uOn, halo }
  }, [proto, big])
  useEffect(() => {
    register({ uOn: rig.uOn, halo: rig.halo })
    return () => register(null)
  }, [register, rig])
  return (
    <group position={[at[0], 0.09, at[1]]}>
      <primitive object={rig.node} />
      <primitive object={rig.sprite} />
    </group>
  )
}

/** The 34 boost pads as the game draws them, dimmed while taken. */
export function Pads({ replay, playback }: { replay: Replay; playback: Playback }) {
  const { scene } = useGLTF(MODEL)
  const rigs = useRef<(PadRig | null)[]>([])
  useFrame(() => {
    replay.pads.forEach((pad, index) => {
      const rig = rigs.current[index]
      if (rig) showGamePad(rig, available(pad, playback.time))
    })
  })
  const large = useMemo(() => scene.getObjectByName("BoostPadLarge") as unknown as Object3D, [scene])
  const small = useMemo(() => scene.getObjectByName("BoostPadSmall") as unknown as Object3D, [scene])
  return (
    <group>
      {replay.pads.map((pad, index) => (
        <GamePad key={index} at={[pad.pos[0], pad.pos[2]]} big={pad.big} proto={pad.big ? large : small}
          register={(rig) => void (rigs.current[index] = rig)} />
      ))}
    </group>
  )
}

function showGamePad(rig: PadRig, up: boolean) {
  rig.uOn.value = up ? 1 : 0.06
  rig.halo.opacity = up ? 0.22 : 0.02
}

/** One pad at `at` ([x, z]): a glowing disc, with an orb over it when it's big. */
export function PadMarker({ at, big, up = true, ref, onClick }: { at: [number, number]; big: boolean; up?: boolean; ref?: Ref<Group>; onClick?: (event: ThreeEvent<MouseEvent>) => void }) {
  return (
    <group ref={ref} position={[at[0], 0.02, at[1]]} onClick={onClick}>
      <mesh rotation-x={-Math.PI / 2}>
        <circleGeometry args={[big ? 1.6 : 0.8, 32]} />
        <meshBasicMaterial color={BOOST} alphaMap={padMask()} transparent opacity={up ? 0.9 : 0.2} blending={AdditiveBlending} depthWrite={false} />
      </mesh>
      {big && (
        <mesh position-y={1} visible={up}>
          <sphereGeometry args={[0.55, 24, 16]} />
          <meshStandardMaterial color={BOOST} emissive={BOOST} emissiveIntensity={1.5} />
        </mesh>
      )}
    </group>
  )
}

/** Shows a pad's group as available or taken, without re-rendering. */
export function showPad(group: Group, up: boolean) {
  const [base, orb] = group.children
  if (orb) orb.visible = up
  ;(base as unknown as { material: { opacity: number } }).material.opacity = up ? 0.9 : 0.2
}

/** Whether a pad is up at `time`. */
export function available(pad: Pad, time: number) {
  let taken = 0
  while (taken < pad.taken.length && pad.taken[taken] <= time) taken++
  return taken % 2 === 0
}

useGLTF.preload(MODEL)
