import { Environment, Lightformer } from "@react-three/drei"
import { Canvas, useFrame } from "@react-three/fiber"
import { Suspense, useMemo, useRef, type ReactNode } from "react"
import { BackSide, CanvasTexture, MathUtils, RepeatWrapping, SRGBColorSpace, Vector3, type DirectionalLight } from "three"
import type { Playback } from "../playback"
import type { Replay } from "../replay/model"
import { ChampionsField } from "./champions"
import { Look } from "./look"
import { Pitch } from "./pitch"
import { Sky, SkyDay } from "./sky"
import { Stadium } from "./stadium"
import { Stands } from "./stands"

/** Where the sun comes from (towards it, from the point it lights). */
const SUN = new Vector3(40, 80, 20).normalize()
/** The shadow map's side (texels). */
const SHADOW_MAP = 4096
const forward = new Vector3()
const focus = new Vector3()

/**
 * The light the shadows come from. Its shadow covers only what the camera is looking at, re-centred each frame: the
 * whole pitch at 2048 texels was 7 cm a texel, and the cars' shadows came out in steps (Luan, 2026-12-25: "HD como o
 * jogo"). Near the floor it's ±22 m, ~1 cm a texel; from high up it widens to the whole pitch. Its centre moves by whole
 * texels so the shadows don't crawl as the camera moves.
 */
function Sun({ intensity = 1.6 }: { intensity?: number }) {
  const light = useRef<DirectionalLight>(null)
  useFrame(({ camera }) => {
    const sun = light.current
    if (!sun) return
    camera.getWorldDirection(forward)
    // Where the view meets the floor, or 30 m ahead when it looks up; kept on the pitch.
    const along = forward.y < -0.05 ? Math.min(60, camera.position.y / -forward.y) : 30
    focus.copy(camera.position).addScaledVector(forward, along)
    focus.set(MathUtils.clamp(focus.x, -45, 45), 0, MathUtils.clamp(focus.z, -60, 60))
    const half = MathUtils.clamp(camera.position.distanceTo(focus) * 0.7 + 12, 22, 75)
    const texel = (2 * half) / SHADOW_MAP
    focus.x = Math.round(focus.x / texel) * texel
    focus.z = Math.round(focus.z / texel) * texel
    sun.target.position.copy(focus)
    sun.target.updateMatrixWorld()
    sun.position.copy(focus).addScaledVector(SUN, 120)
    const shadow = sun.shadow.camera
    if (shadow.right !== half) {
      shadow.left = shadow.bottom = -half
      shadow.right = shadow.top = half
      shadow.updateProjectionMatrix()
    }
  })
  return (
    <directionalLight
      ref={light}
      intensity={intensity}
      castShadow
      shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]}
      shadow-bias={-0.0003}
      shadow-normalBias={0.02}
    >
      <orthographicCamera attach="shadow-camera" args={[-30, 30, 30, -30, 1, 260]} />
    </directionalLight>
  )
}

/**
 * The daylight reflection environment for the day arena (glossy car paint, glass and the stadium's metals): a sky
 * gradient, a stadium ring with stands, ad boards and turf around the horizon (a painted cylinder), green turf below
 * and a small bright sun matching the scene's sun direction, at a low intensity so it doesn't wash the lit arena out.
 */
function DayEnvironment() {
  const ring = useMemo(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 1024
    canvas.height = 256
    const g = canvas.getContext("2d")!
    const sky = g.createLinearGradient(0, 0, 0, 140)
    sky.addColorStop(0, "#6d9bd8")
    sky.addColorStop(1, "#b9d6f5")
    g.fillStyle = sky
    g.fillRect(0, 0, 1024, 256)
    // Stands: dark terraces dotted with a colourful crowd.
    g.fillStyle = "#2f394a"
    g.fillRect(0, 88, 1024, 112)
    const palette = ["#2a5df0", "#ff7a24", "#e8ecf5", "#ffcc44", "#d43a30", "#30d4d8", "#8a52e6", "#4fbf5a"]
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 900; i++) {
      g.fillStyle = palette[Math.floor(rand() * palette.length)]
      g.globalAlpha = 0.55 + rand() * 0.4
      g.fillRect(rand() * 1024, 92 + rand() * 96, 3 + rand() * 3, 3 + rand() * 4)
    }
    g.globalAlpha = 1
    // LED ad boards along the wall, team colours either side.
    for (let x = 0; x < 1024; x += 16) {
      const side = Math.sin((x / 1024) * Math.PI * 2)
      g.fillStyle = side > 0 ? "#ff8c2a" : "#4a9bff"
      g.globalAlpha = 0.75
      g.fillRect(x + 2, 200, 10, 10)
    }
    g.globalAlpha = 1
    g.fillStyle = "#d9e2ec"
    g.fillRect(0, 186, 1024, 5)
    g.fillStyle = "#8d99a8"
    g.fillRect(0, 212, 1024, 18)
    g.fillStyle = "#54683f"
    g.fillRect(0, 230, 1024, 26)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.wrapS = RepeatWrapping
    return texture
  }, [])
  return (
    <Environment resolution={512} frames={1} environmentIntensity={0.45}>
      <mesh scale={100}>
        <sphereGeometry args={[1, 32, 16]} />
        <shaderMaterial
          side={BackSide}
          vertexShader={/* glsl */ `
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={/* glsl */ `
            varying vec3 vDir;
            void main() {
              float h = clamp(vDir.y, 0.0, 1.0);
              vec3 horizon = vec3(0.62, 0.78, 0.98);
              vec3 zenith = vec3(0.11, 0.30, 0.76);
              vec3 col = mix(horizon, zenith, pow(h, 0.55));
              if (vDir.y < 0.0) col = mix(horizon, vec3(0.16, 0.22, 0.2), clamp(-vDir.y * 4.0, 0.0, 1.0));
              gl_FragColor = vec4(col, 1.0);
            }
          `}
        />
      </mesh>
      <mesh position={[0, 20, 0]}>
        <cylinderGeometry args={[85, 85, 40, 48, 1, true]} />
        <meshBasicMaterial map={ring} side={BackSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, -25, 0]} rotation-x={-Math.PI / 2} scale={[220, 220, 1]}>
        <planeGeometry />
        <meshBasicMaterial color="#42592f" toneMapped={false} />
      </mesh>
      <mesh position={[SUN.x * 70, SUN.y * 70, SUN.z * 70]}>
        <sphereGeometry args={[1.6, 16, 8]} />
        <meshBasicMaterial color={[45, 43, 38]} toneMapped={false} />
      </mesh>
    </Environment>
  )
}

/**
 * What surrounds the pitch. `drawn` is RLR's own night arena (pitch, stands and
 * repainted backdrop); `champions-day` is Champions Field (Day) built from the
 * game's CS_Day packages, with its daytime sky and lighting, for `cs_day_p` replays.
 */
export type ArenaLook = "drawn" | "champions-day"

/** The lit stadium and pitch, with whatever goes on it as children. */
export function Arena({ children, onMissed, arena = "drawn", replay, playback }: { children: ReactNode; onMissed?: () => void; arena?: ArenaLook; replay?: Replay; playback?: Playback }) {
  const day = arena === "champions-day"
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [-58, 34, 0], fov: 60, near: 0.1, far: 2000 }}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      onPointerMissed={onMissed}
    >
      <color attach="background" args={[day ? "#9fc8f2" : "#050a1a"]} />
      {/* Close enough to dim the far end of the pitch a little and the stands more: the depth the eye reads. */}
      <fog attach="fog" args={day ? ["#b7d3f2", 260, 1400] : ["#050a1a", 60, 330]} />
      <hemisphereLight args={day ? ["#dce9ff", "#7c8f6a", 0.95] : ["#c9d6ff", "#0b1430", 0.6]} />
      <Sun intensity={day ? 2.6 : 1.6} />
      {day ? (
        <DayEnvironment />
      ) : (
        <Environment resolution={256}>
          <Lightformer form="rect" intensity={2} position={[0, 30, 0]} rotation-x={Math.PI / 2} scale={[80, 100, 1]} />
          <Lightformer form="rect" color="#85a7ff" intensity={1.5} position={[-60, 10, 0]} rotation-y={Math.PI / 2} scale={[100, 10, 1]} />
          <Lightformer form="rect" color="#ffb067" intensity={1} position={[60, 10, 0]} rotation-y={-Math.PI / 2} scale={[100, 10, 1]} />
        </Environment>
      )}
      {day ? <SkyDay sun={SUN.toArray() as [number, number, number]} /> : <Sky />}
      <Suspense fallback={null}>
        {day ? (
          <ChampionsField replay={replay} playback={playback} />
        ) : (
          <>
            <Stadium />
            <Stands />
            <Pitch />
          </>
        )}
      </Suspense>
      {children}
      <Look />
    </Canvas>
  )
}
