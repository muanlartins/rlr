import { useGLTF } from "@react-three/drei"
import { useFrame, useThree } from "@react-three/fiber"
import { useEffect, useMemo, useRef } from "react"
import {
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
  type Texture,
} from "three"
import type { Playback } from "../playback"
import type { Replay } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { BALL_RADIUS } from "./field"

const MODEL = `${import.meta.env.BASE_URL}models/ball.glb`
/** The speed trail: how far back (s) and how many samples. */
const TRAIL = { seconds: 0.38, samples: 30 }

const point = new Vector3()
const ignored = new Quaternion()
const camera = new Vector3()
const tangent = new Vector3()
const toward = new Vector3()
const side = new Vector3()
const samples = Array.from({ length: TRAIL.samples }, () => new Vector3())
const speeds = new Float32Array(TRAIL.samples)

let halo: Texture | undefined
function haloTexture() {
  if (halo) return halo
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 128
  const g = canvas.getContext("2d")!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, "rgba(255,255,255,1)")
  grad.addColorStop(0.28, "rgba(190,215,255,0.55)")
  grad.addColorStop(0.65, "rgba(120,160,255,0.14)")
  grad.addColorStop(1, "rgba(80,120,255,0)")
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  halo = new CanvasTexture(canvas)
  return halo
}

let blob: Texture | undefined
function blobTexture() {
  if (blob) return blob
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 128
  const g = canvas.getContext("2d")!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, "rgba(0,0,0,0.85)")
  grad.addColorStop(0.5, "rgba(0,0,0,0.42)")
  grad.addColorStop(1, "rgba(0,0,0,0)")
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  blob = new CanvasTexture(canvas)
  return blob
}

const RING_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uOpacity;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float outer = smoothstep(0.055, 0.0, abs(r - 0.78));
    float inner = smoothstep(0.03, 0.0, abs(r - 0.52)) * 0.32;
    float glow = smoothstep(0.16, 0.0, abs(r - 0.78)) * 0.35;
    float a = max(outer, inner) + glow;
    vec3 colour = mix(vec3(0.35, 0.62, 1.5), vec3(1.8, 2.2, 3.0), outer);
    gl_FragColor = vec4(colour * a, a * uOpacity);
  }
`

function speedAt(ball: Replay["ball"], frame: number) {
  const f = Math.max(0, Math.min(ball.vel.length / 3 - 1, frame))
  return Math.hypot(ball.vel[f * 3], ball.vel[f * 3 + 1], ball.vel[f * 3 + 2])
}

/**
 * The ball, with its game-like effects: a speed trail that brightens as it
 * goes faster, a halo at supersonic speed, a projected ring and soft shadow on
 * the floor under it, and its own shadow. Read from the replay, so scrubbing
 * and stepping show the same.
 */
export function Ball({ replay, playback }: { replay: Replay; playback: Playback }) {
  const { scene } = useGLTF(MODEL)
  const scale = useMemo(() => BALL_RADIUS / (new Box3().setFromObject(scene).getSize(new Vector3()).x / 2), [scene])
  useEffect(() => {
    scene.traverse((part) => {
      const mesh = part as Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = false
      const material = mesh.material as MeshStandardMaterial
      if (material.isMeshStandardMaterial) {
        // The game's ball diffuse is a fairly dark grey; brighten it a touch and let the stadium light catch it.
        material.color.setScalar(1.2)
        material.roughness = 0.44
        material.envMapIntensity = 1.4
      }
    })
  }, [scene])

  const root = useRef<Group>(null)
  const indicator = useRef<Group>(null)
  const ring = useRef<Mesh>(null)
  const shadow = useRef<Mesh>(null)
  const glow = useRef<Mesh>(null)
  const cam = useThree((state) => state.camera) as PerspectiveCamera

  const trail = useMemo(() => {
    const geometry = new BufferGeometry()
    const count = TRAIL.samples * 2
    const pos = new Float32Array(count * 3)
    const uv = new Float32Array(count * 2)
    const alpha = new Float32Array(count)
    for (let i = 0; i < TRAIL.samples; i++) {
      uv[i * 4] = 0
      uv[i * 4 + 1] = i / (TRAIL.samples - 1)
      uv[i * 4 + 2] = 1
      uv[i * 4 + 3] = i / (TRAIL.samples - 1)
    }
    const indices: number[] = []
    for (let i = 0; i + 1 < TRAIL.samples; i++) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    geometry.setAttribute("position", new BufferAttribute(pos, 3))
    geometry.setAttribute("uv", new BufferAttribute(uv, 2))
    geometry.setAttribute("aAlpha", new BufferAttribute(alpha, 1))
    geometry.setIndex(indices)
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          vAlpha = aAlpha;
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec2 vUv;
        void main() {
          float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float core = smoothstep(0.0, 0.58, edge);
          vec3 colour = mix(vec3(0.28, 0.52, 1.4), vec3(1.5, 1.85, 2.5), core);
          gl_FragColor = vec4(colour * core, core * vAlpha);
        }`,
    })
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 2
    return { mesh, geometry }
  }, [])

  const ringMaterial = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: RING_FRAGMENT,
      }),
    [],
  )
  const shadowMaterial = useMemo(
    () => new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0, toneMapped: false }),
    [],
  )
  const glowMaterial = useMemo(
    () =>
      new MeshBasicMaterial({
        map: haloTexture(),
        color: new Color("#bcd4ff").multiplyScalar(1.5),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        opacity: 0,
        toneMapped: false,
      }),
    [],
  )

  useFrame(() => {
    const group = root.current
    if (!group) return
    const { times, ball } = replay
    const moment = momentAt(times, playback.time)
    group.visible = poseAt(ball, times, moment, group.position, group.quaternion)
    if (!group.visible) {
      if (indicator.current) indicator.current.visible = false
      if (glow.current) glow.current.visible = false
      trail.mesh.visible = false
      return
    }
    if (glow.current) glow.current.visible = true
    if (indicator.current) indicator.current.visible = true
    const speedNow = speedAt(ball, moment.frame)

    // Halo at supersonic speed.
    if (glow.current) {
      glow.current.position.copy(group.position)
      glow.current.quaternion.copy(cam.quaternion)
      const lit = Math.min(1, Math.max(0, (speedNow - 20) / 6))
      glowMaterial.opacity = lit * lit * 0.6
      glow.current.scale.setScalar(2.3 + Math.min(1.6, speedNow * 0.05))
    }

    // Ground ring and soft blob under it, following the ball's height.
    const height = Math.max(0, group.position.y - BALL_RADIUS)
    if (indicator.current) indicator.current.position.set(group.position.x, 0, group.position.z)
    if (ring.current) {
      ring.current.scale.setScalar(1 + height * 0.018)
      ringMaterial.uniforms.uOpacity.value = 0.34 + 0.28 * Math.min(1, height / 9)
    }
    if (shadow.current) {
      const spread = BALL_RADIUS * 2.15 + height * 0.25
      shadow.current.scale.setScalar(spread)
      shadowMaterial.opacity = 0.5 * Math.exp(-height * 0.18)
    }

    // Speed trail ribbon, built from the replay's own past.
    trail.mesh.visible = true
    cam.getWorldPosition(camera)
    let lastValid = group.position
    for (let i = 0; i < TRAIL.samples; i++) {
      const u = i / (TRAIL.samples - 1)
      const time = playback.time - TRAIL.seconds * (1 - u)
      const sample = momentAt(times, time)
      if (poseAt(ball, times, sample, point, ignored)) lastValid = point
      else point.copy(lastValid)
      samples[i].copy(point)
      speeds[i] = speedAt(ball, sample.frame)
    }
    const pos = trail.geometry.attributes.position as BufferAttribute
    const alpha = trail.geometry.attributes.aAlpha as BufferAttribute
    for (let i = 0; i < TRAIL.samples; i++) {
      const u = i / (TRAIL.samples - 1)
      const strength = Math.min(1, Math.max(0, (speeds[i] - 8) / 16))
      const prev = samples[i > 0 ? i - 1 : 0]
      const next = samples[i + 1 < TRAIL.samples ? i + 1 : TRAIL.samples - 1]
      tangent.subVectors(next, prev)
      toward.copy(samples[i]).sub(camera)
      if (tangent.lengthSq() < 1e-10 || toward.lengthSq() < 1e-10) {
        alpha.setX(i * 2, 0)
        alpha.setX(i * 2 + 1, 0)
        continue
      }
      side.crossVectors(tangent, toward).normalize()
      const width = (0.04 + 0.15 * strength) * (0.25 + 0.75 * u)
      side.multiplyScalar(width * (0.15 + 0.85 * strength))
      samples[i].addScaledVector(side, -1).toArray(pos.array, i * 6)
      samples[i].addScaledVector(side, 2).toArray(pos.array, i * 6 + 3)
      samples[i].addScaledVector(side, -1)
      const a = Math.pow(u, 1.55) * strength * 0.72
      alpha.setX(i * 2, a)
      alpha.setX(i * 2 + 1, a)
    }
    pos.needsUpdate = true
    alpha.needsUpdate = true
  })

  return (
    <>
      <group ref={root}>
        {/* Scales a group, not the model: the loaded model is shared, so it must keep its own size to be measured again. */}
        <group scale={scale}>
          <primitive object={scene} />
        </group>
      </group>
      <mesh ref={glow} renderOrder={1} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <primitive object={glowMaterial} attach="material" />
      </mesh>
      <group ref={indicator}>
        <mesh ref={shadow} rotation-x={-Math.PI / 2} position-y={0.014} renderOrder={1}>
          <planeGeometry args={[1, 1]} />
          <primitive object={shadowMaterial} attach="material" />
        </mesh>
        <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.024} renderOrder={2} frustumCulled={false}>
          <planeGeometry args={[3.4, 3.4]} />
          <primitive object={ringMaterial} attach="material" />
        </mesh>
      </group>
      <primitive object={trail.mesh} />
    </>
  )
}

useGLTF.preload(MODEL)
