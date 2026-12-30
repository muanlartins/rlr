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
  SphereGeometry,
  Vector3,
  type PerspectiveCamera,
  type Texture,
} from "three"
import type { Playback } from "../playback"
import type { Contact } from "../replay/contact"
import type { Replay } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { BALL_RADIUS } from "./field"
import { besideBall, underBall } from "./rlCamera"

const MODEL = `${import.meta.env.BASE_URL}models/ball.glb`
/** The speed trail: how far back (s) and how many samples. */
const TRAIL = { seconds: 0.38, samples: 30 }
/** How long (s) a touch flashes the ball. */
const TOUCH = 0.32

const point = new Vector3()
const ignored = new Quaternion()
const camera = new Vector3()
const tangent = new Vector3()
const toward = new Vector3()
const side = new Vector3()
const samples = Array.from({ length: TRAIL.samples }, () => new Vector3())
const speeds = new Float32Array(TRAIL.samples)
const projectionPoint = new Vector3()
const projectionNormal = new Vector3(0, 1, 0)
const wallPoint = new Vector3()
const wallNormal = new Vector3(1, 0, 0)
const ringAxis = new Vector3(0, 0, 1)
const ringFacing = new Quaternion()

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

/** The ball indicator: a white ring with a soft halo that fills in as the ball nears the surface. */
const RING_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uOpacity;
  uniform float uFill;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ring = smoothstep(0.06, 0.016, abs(r - 0.80));
    float glow = smoothstep(0.24, 0.0, abs(r - 0.80)) * 0.28;
    float disc = smoothstep(0.80, 0.72, r) * uFill;
    float a = (ring * (0.75 + 0.35 * uFill) + glow + disc * 0.72) * uOpacity;
    vec3 colour = vec3(1.25, 1.55, 2.05);
    gl_FragColor = vec4(colour * (ring * 1.5 + glow + disc * 0.9), a);
  }
`

const RING_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

/** A touch flash around the ball: a soft white rim that swells and fades on every contact. */
const FLASH_VERTEX = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`
const FLASH_FRAGMENT = /* glsl */ `
  uniform float uFlash;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.7);
    float a = (0.035 + 0.965 * rim) * uFlash;
    gl_FragColor = vec4(vec3(0.95, 1.2, 1.65) * (0.25 + 1.15 * rim), a);
  }
`

function speedAt(ball: Replay["ball"], frame: number) {
  const f = Math.max(0, Math.min(ball.vel.length / 3 - 1, frame))
  return Math.hypot(ball.vel[f * 3], ball.vel[f * 3 + 1], ball.vel[f * 3 + 2])
}

/** The most recent contact within `window` seconds before/at `time`. */
function latestContact(contacts: Contact[], time: number, window: number): Contact | undefined {
  let low = 0
  let high = contacts.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (contacts[middle].time <= time) low = middle + 1
    else high = middle
  }
  const contact = contacts[low - 1]
  return contact && time - contact.time < window ? contact : undefined
}

/* -------------------------------------------------------------------------- */
/* surface indicators                                                          */
/* -------------------------------------------------------------------------- */

const shadowMaterial = new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0, toneMapped: false })

const flashGeometry = new SphereGeometry(1, 24, 16)

function ringMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uOpacity: { value: 0 }, uFill: { value: 0 } },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
  })
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function placeRing(mesh: Mesh | null, material: ShaderMaterial, at: Vector3, normal: Vector3, opacity: number, fill = 0) {
  if (!mesh) return
  mesh.visible = opacity > 0.004
  if (!mesh.visible) return
  ringFacing.setFromUnitVectors(ringAxis, normal)
  // On walls lift the ring clear of the decorative trim and ad boards in front of them.
  const lift = Math.abs(normal.y) > 0.55 ? 0.03 : 0.24
  mesh.position.copy(at).addScaledVector(normal, lift)
  mesh.quaternion.copy(ringFacing)
  material.uniforms.uOpacity.value = opacity
  material.uniforms.uFill.value = fill
}

/**
 * The ball, with its game-like effects: a speed trail that brightens as it goes faster, a halo at supersonic speed,
 * a white ring on the surface it is about to hit (and the game's ring on the floor/ramp under an airborne ball), a
 * flash around the ball on every touch, and its own shadow. Read from the replay, so scrubbing and stepping show the
 * same.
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
  const shadow = useRef<Mesh>(null)
  const glow = useRef<Mesh>(null)
  const projected = useRef<Mesh>(null)
  const walled = useRef<Mesh>(null)
  const flash = useRef<Mesh>(null)
  const cam = useThree((state) => state.camera) as PerspectiveCamera

  const materials = useMemo(
    () => ({
      projected: ringMaterial(),
      walled: ringMaterial(),
      flash: new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uFlash: { value: 0 } },
        vertexShader: FLASH_VERTEX,
        fragmentShader: FLASH_FRAGMENT,
      }),
      shadow: shadowMaterial,
    }),
    [],
  )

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
      if (glow.current) glow.current.visible = false
      if (shadow.current) shadow.current.visible = false
      if (flash.current) flash.current.visible = false
      if (projected.current) projected.current.visible = false
      if (walled.current) walled.current.visible = false
      trail.mesh.visible = false
      return
    }
    if (glow.current) glow.current.visible = true
    const speedNow = speedAt(ball, moment.frame)
    const ballPos = group.position

    // Halo at supersonic speed.
    if (glow.current) {
      glow.current.position.copy(ballPos)
      glow.current.quaternion.copy(cam.quaternion)
      const lit = Math.min(1, Math.max(0, (speedNow - 20) / 6))
      glowMaterial.opacity = lit * lit * 0.6
      glow.current.scale.setScalar(2.3 + Math.min(1.6, speedNow * 0.05))
    }

    // Touch flash on the ball for every contact (soft touches included).
    const contact = latestContact(replay.contacts ?? [], playback.time, TOUCH)
    let touchFlash = 0
    if (contact) {
      const age = Math.max(0, Math.min(1, (playback.time - contact.time) / TOUCH))
      const hitSpeed = speedAt(ball, momentAt(times, contact.time).frame)
      const strength = 0.34 + 0.38 * Math.min(1, hitSpeed / 25)
      touchFlash = Math.pow(1 - age, 2) * strength
    }
    materials.flash.uniforms.uFlash.value = touchFlash
    if (flash.current) {
      flash.current.visible = touchFlash > 0.005
      if (flash.current.visible) flash.current.scale.setScalar(BALL_RADIUS * 1.05 * (1 + 0.22 * (1 - touchFlash)))
    }

    // Surface shadows: the game's ring projected vertically onto the floor/ramp below the ball and horizontally onto
    // the wall beside it. Both brighten and fill in as the ball nears the surface.
    const pulse = 0.92 + 0.08 * Math.sin(playback.time * 11)
    const floorOk = underBall(ballPos, projectionPoint, projectionNormal)
    const floorGap = floorOk ? Math.max(0, _air.copy(ballPos).sub(projectionPoint).dot(projectionNormal) - BALL_RADIUS) : Infinity
    if (floorGap > 0.12 && floorGap < 9) {
      const near = 1 - Math.min(1, floorGap / 6)
      placeRing(projected.current, materials.projected, projectionPoint, projectionNormal, (0.26 + 0.64 * near) * pulse, smoothstep(0.42, 0.9, near))
    } else placeRing(projected.current, materials.projected, projectionPoint, projectionNormal, 0)

    const wallOk = besideBall(ballPos, wallPoint, wallNormal)
    const wallGap = wallOk ? Math.max(0, _air.copy(ballPos).sub(wallPoint).dot(wallNormal) - BALL_RADIUS) : Infinity
    if (wallGap > 0.12 && wallGap < 9) {
      const near = 1 - Math.min(1, wallGap / 8.5)
      placeRing(walled.current, materials.walled, wallPoint, wallNormal, (0.22 + 0.64 * near) * pulse, smoothstep(0.38, 0.9, near))
    } else placeRing(walled.current, materials.walled, wallPoint, wallNormal, 0)

    // Soft blob shadow on the surface under the ball, following its height.
    if (shadow.current) {
      shadow.current.visible = true
      const normal = floorOk ? projectionNormal : WORLD_UP
      if (!floorOk) _drop.set(ballPos.x, 0, ballPos.z)
      const at = floorOk ? projectionPoint : _drop
      ringFacing.setFromUnitVectors(ringAxis, normal)
      shadow.current.position.copy(at).addScaledVector(normal, 0.014)
      shadow.current.quaternion.copy(ringFacing)
      const height = Math.max(0, _air.copy(ballPos).sub(at).dot(normal))
      const spread = BALL_RADIUS * 2.15 + height * 0.25
      shadow.current.scale.setScalar(spread)
      shadowMaterial.opacity = 0.5 * Math.exp(-height * 0.18)
    }

    // Speed trail ribbon, built from the replay's own past.
    trail.mesh.visible = true
    cam.getWorldPosition(camera)
    let lastValid = ballPos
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
        <mesh ref={flash} geometry={flashGeometry} material={materials.flash} visible={false} renderOrder={4} frustumCulled={false} />
      </group>
      <mesh ref={glow} renderOrder={1} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <primitive object={glowMaterial} attach="material" />
      </mesh>
      <mesh ref={shadow} material={materials.shadow} renderOrder={1} visible={false} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={projected} material={materials.projected} renderOrder={2} visible={false} frustumCulled={false}>
        <planeGeometry args={[2.6, 2.6]} />
      </mesh>
      <mesh ref={walled} material={materials.walled} renderOrder={2} visible={false} frustumCulled={false}>
        <planeGeometry args={[2.6, 2.6]} />
      </mesh>
      <primitive object={trail.mesh} />
    </>
  )
}

const WORLD_UP = new Vector3(0, 1, 0)
const _air = new Vector3()
const _drop = new Vector3()

useGLTF.preload(MODEL)
