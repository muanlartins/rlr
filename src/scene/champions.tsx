import { useGLTF, useTexture } from "@react-three/drei"
import { useFrame } from "@react-three/fiber"
import { useMemo } from "react"
import {
  AdditiveBlending, ClampToEdgeWrapping, DoubleSide, Mesh, MeshStandardMaterial, NoColorSpace, Quaternion, RepeatWrapping, Vector3,
  type Object3D, type Texture,
} from "three"
import type { Playback } from "../playback"
import type { Replay } from "../replay/model"
import { momentAt, poseAt } from "../replay/sample"
import { arenaShell } from "./shell"

const MODEL = `${import.meta.env.BASE_URL}models/champions-field-day.glb`
const GRASS_PATTERN = `${import.meta.env.BASE_URL}models/grass_pattern.webp`
const GRASS_MASK = `${import.meta.env.BASE_URL}models/grass_mask.webp`
const GRASS_GRAIN = `${import.meta.env.BASE_URL}models/grass_grain.webp`
const GRASS_GRAIN_MASK = `${import.meta.env.BASE_URL}models/grass_grain_mask.webp`
const GRASS_BLADES = `${import.meta.env.BASE_URL}models/grass_blades.webp`
const GRASS_LIGHT = `${import.meta.env.BASE_URL}models/grass_light.webp`
const FORCEFIELD_HEX = `${import.meta.env.BASE_URL}models/forcefield_hex.webp`

type Shader = { vertexShader: string; fragmentShader: string }

/** World position into the fragment shader, so team colours follow the two halves of the pitch. */
function worldVarying(shader: Shader) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vArenaWorld;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvArenaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;")
  shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vArenaWorld;")
}

/** Blue on Blue's half (-z), orange on Orange's (+z). */
const TEAM_SIDE = "smoothstep(-28.0, 28.0, vArenaWorld.z)"

const GRASS = /CS_GroomedGrass_Team|CS_Grass_Base_MIC|CS_Grass_LOD_Team/
const TRIM_GLOW = /:(MIC_CS_Trim01|MIC_CS_GC_Trim01)$/
const TEAM_STRIPS = /:(TC_FieldTrimGlow|TC_AdTrimGlow|CS_LCD_glow_MAT|CS_CornerArrows_MAT)/

/**
 * The turf, composed in world space from the game's own textures:
 * `uGrassPattern` is the half-pitch skin (`CS_FieldGrassPattern_Half_D`: mown green turf and white lines), laid from
 * the goal line to the halfway line for both halves, and `uGrassMask` is the team-paint mask from its alpha channel
 * (kept as separate files: lossy WebP throws colour away under transparent pixels). `uGrassGrain`/`uGrassGrainMask`
 * (`RockyDirt_N`'s normal and alpha: clumpy surface) and `uGrassBlades` (`GrassStrip_Quarter_N`) tile over it for the
 * granular flecks and the blade tilt. The shader paints the team zones, keeps the lines white and turns the result
 * into linear light.
 */
const GRASS_MAP = `#include <map_fragment>
{
  vec3 gp = vArenaWorld;
  vec2 skinUv = vec2((1023.5 + gp.x * 16.404) / 2048.0, (1022.5 - abs(gp.z) * 15.46875) / 1024.0);
  vec3 sc = texture2D(uGrassPattern, skinUv).rgb;
  float paintMask = texture2D(uGrassMask, skinUv).r;
  float lum = dot(sc, vec3(0.299, 0.587, 0.114));
  float hi = max(sc.r, max(sc.g, sc.b));
  float lo = min(sc.r, min(sc.g, sc.b));
  float sat = (hi - lo) / max(hi, 0.001);
  float lineW = smoothstep(0.39, 0.45, lum) * (1.0 - smoothstep(0.18, 0.32, sat));
  float mow = clamp(lum / 0.255, 0.6, 1.5);
  float band = smoothstep(0.80, 1.22, mow);
  float shade = texture2D(uGrassLight, skinUv).r;

  vec2 gUv1 = gp.xz / 3.1;
  vec2 gUv2 = vec2(gp.x * 0.71 - gp.z * 0.12, gp.x * 0.12 + gp.z * 0.71) / 1.35;
  float grain = texture2D(uGrassGrainMask, gUv1).r * 0.62 + texture2D(uGrassGrainMask, gUv2).r * 0.38;
  vec2 gN = vec2((texture2D(uGrassGrain, gUv1).r - 0.28) * 2.0, (texture2D(uGrassGrain, gUv1).g - 0.5) * 2.0);
  vec2 bN = texture2D(uGrassBlades, vec2(gp.x * 2.8, gp.z * 11.2)).rg;
  float tilt = gN.y * 0.5 + (bN.y - 0.35) * 0.35;

  vec3 turf = sc * vec3(1.22, 1.30, 1.12);
  turf *= 0.93 + 0.12 * band;
  float side = smoothstep(-0.25, 0.25, gp.z);
  vec3 paint = mix(vec3(0.18, 0.41, 1.00), vec3(0.83, 0.40, 0.10), side);
  paint *= 0.72 + 0.36 * mow;
  float paintW = clamp(paintMask * 4.2, 0.0, 1.0);
  vec3 albedo = mix(turf, paint, paintW);
  albedo = mix(albedo, vec3(0.70, 0.71, 0.63), lineW);
  albedo *= clamp(shade * 1.06, 0.70, 1.10);
  albedo *= 0.42 + 1.22 * grain + 0.12 * tilt;
  diffuseColor.rgb = pow(clamp(albedo, 0.0, 1.0), vec3(2.2));
}`

const GRASS_NORMAL = `#include <normal_fragment_maps>
{
  vec3 gp = vArenaWorld;
  vec2 gUv = gp.xz / 3.1;
  vec2 gN = vec2((texture2D(uGrassGrain, gUv).r - 0.28) * 2.0, (texture2D(uGrassGrain, gUv).g - 0.5) * 2.0);
  vec2 bN = texture2D(uGrassBlades, vec2(gp.x * 2.8, gp.z * 11.2)).rg;
  vec2 nxy = gN * 0.55 + vec2((bN.x - 0.48) * 0.5, (bN.y - 0.35) * 0.5);
  vec3 viewTilt = (viewMatrix * vec4(nxy.x, 0.0, nxy.y, 0.0)).xyz;
  normal = normalize(normal + viewTilt * 0.7);
}`

/** Team-coloured paint for the mown grass, with the painted boxes in front of each goal. */
function patchGrass(
  material: MeshStandardMaterial,
  pattern: Texture, mask: Texture, grain: Texture, grainMask: Texture, blades: Texture, light: Texture,
) {
  const uniforms = {
    uGrassPattern: { value: pattern }, uGrassMask: { value: mask },
    uGrassGrain: { value: grain }, uGrassGrainMask: { value: grainMask }, uGrassBlades: { value: blades },
    uGrassLight: { value: light },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vArenaWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvArenaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vArenaWorld;
        uniform sampler2D uGrassPattern;
        uniform sampler2D uGrassMask;
        uniform sampler2D uGrassGrain;
        uniform sampler2D uGrassGrainMask;
        uniform sampler2D uGrassBlades;
        uniform sampler2D uGrassLight;`,
      )
      .replace("#include <map_fragment>", GRASS_MAP)
      .replace("#include <normal_fragment_maps>", GRASS_NORMAL)
  }
  material.customProgramCacheKey = () => "rlr-arena-grass"
  material.needsUpdate = true
}

/** Glowing trim and LED strips: greyscale emissive maps tinted blue or orange by half. */
function patchTeamGlow(material: MeshStandardMaterial, gain: number) {
  material.onBeforeCompile = (shader) => {
    worldVarying(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      vec3 arenaEmissive = mix(vec3(0.08, 0.36, 1.55), vec3(1.70, 0.38, 0.05), ${TEAM_SIDE});
      totalEmissiveRadiance *= arenaEmissive * ${gain.toFixed(2)};`,
    )
  }
  material.customProgramCacheKey = () => `rlr-arena-glow-${gain}`
  material.needsUpdate = true
}

/**
 * LED trim tubes (`TC_FieldTrimGlow*`): the game's strips are mapped with a dark moving pattern (`Projectile_Mask_T`,
 * mean ~0.04), so a plain emissive multiply leaves them nearly black. Draw them as bright team-coloured light with
 * the mask only modulating it (0.7 base + pattern).
 */
function patchTeamStrip(material: MeshStandardMaterial, gain: number) {
  material.onBeforeCompile = (shader) => {
    worldVarying(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      {
        vec3 arenaEmissive = mix(vec3(0.08, 0.36, 1.55), vec3(1.70, 0.38, 0.05), ${TEAM_SIDE});
        float trimMask = clamp(dot(totalEmissiveRadiance, vec3(0.3333)) , 0.0, 1.0);
        totalEmissiveRadiance = arenaEmissive * (0.68 + 0.75 * trimMask) * ${gain.toFixed(2)};
      }`,
    )
  }
  material.customProgramCacheKey = () => `rlr-arena-strip-${gain}`
  material.needsUpdate = true
}

/** Applies the viewer's material patches to the arena scene (in place). */
export function prepareChampionsScene(
  scene: Object3D,
  pattern: Texture, mask: Texture, grain: Texture, grainMask: Texture, blades: Texture, light: Texture,
) {
  scene.traverse((part) => {
    const mesh = part as Mesh
    if (!mesh.isMesh) return
    // The arena does not cast the dynamic sun shadow: the cars and ball do.
    mesh.castShadow = false
    mesh.receiveShadow = true
    const material = mesh.material as MeshStandardMaterial
    const name = material.name ?? ""
    if (GRASS.test(name)) {
      patchGrass(material, pattern, mask, grain, grainMask, blades, light)
    } else if (TRIM_GLOW.test(name) && material.emissiveMap) {
      patchTeamGlow(material, 1.7)
    } else if (/:(TC_FieldTrimGlow_\d+_MIC)$/.test(name)) {
      patchTeamStrip(material, 1.35)
    } else if (TEAM_STRIPS.test(name)) {
      patchTeamGlow(material, 1.5)
    } else if (/CS_ForceField_HexGage_Day_MIC$/.test(name)) {
      // The force field's frame strips (CS_Lattice_01, the game's thin ribs and roof rim): clean additive team glow.
      material.emissiveMap = null
      material.blending = AdditiveBlending
      material.transparent = true
      material.depthWrite = false
      material.opacity = 1
      material.color.setRGB(0, 0, 0)
      material.emissive.setRGB(1, 1, 1)
      material.roughness = 1
      material.metalness = 0
      patchTeamGlow(material, 0.2)
    } else if (/:(StadiumGlass_Mat)$/.test(name)) {
      // The arena's glass wall: a bluish pane with a little sheen and sky reflection so the boundary reads.
      material.opacity = 0.26
      material.color.setRGB(0.58, 0.74, 1.0)
      material.metalness = 0.35
      material.roughness = 0.05
      material.envMapIntensity = 2.2
    } else if (/:(GoalHexGlass_MIC)$/.test(name)) {
      material.opacity = 0.36
      material.envMapIntensity = 2.0
    }
    if (/TC_AdScreen/.test(name)) {
      // The LED ribbons are seen at grazing angles: without anisotropic filtering the mips blur the ads to blue.
      if (material.map) { material.map.anisotropy = 16; material.map.needsUpdate = true }
      if (material.emissiveMap) { material.emissiveMap.anisotropy = 16; material.emissiveMap.needsUpdate = true }
    }
    if (material.transparent) {
      material.depthWrite = false
      material.side = DoubleSide
    }
    material.needsUpdate = true
  })
}

/**
 * The arena's force field wall: the boundary around the pitch (walls, rounded corners and ceiling ramp from the
 * physics outline, like the night arena's glass) traced with the game's hex lattice (`forcefield_hex.webp`), faint
 * everywhere, tinted blue/orange by half, and lighting up near the ball as the game's `ForceField_HexGage` shader
 * does (`BallPosition`). Drawn additively over the arena so the players and crowd stay visible through it.
 */
function Forcefield({ replay, playback, hex }: { replay: Replay; playback: Playback; hex: Texture }) {
  const geometry = useMemo(() => arenaShell(() => 1).walls, [])
  const lines = useMemo(() => {
    hex.wrapS = hex.wrapT = RepeatWrapping
    hex.flipY = false
    hex.colorSpace = NoColorSpace
    hex.needsUpdate = true
    return {
      uHex: { value: hex },
      uBall: { value: new Vector3(0, -1000, 0) },
      uTile: { value: 6.5 },
    }
  }, [hex])
  const ball = useMemo(() => new Vector3(), [])
  const spin = useMemo(() => new Quaternion(), [])
  useFrame(() => {
    const moment = momentAt(replay.times, playback.time)
    if (poseAt(replay.ball, replay.times, moment, ball, spin)) lines.uBall.value.copy(ball)
    else lines.uBall.value.set(0, -1000, 0)
  })
  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={5}>
      <shaderMaterial
        uniforms={lines}
        transparent
        depthWrite={false}
        side={DoubleSide}
        blending={AdditiveBlending}
        vertexShader={FORCEFIELD_VERTEX}
        fragmentShader={FORCEFIELD_FRAGMENT}
      />
    </mesh>
  )
}

const FORCEFIELD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const FORCEFIELD_FRAGMENT = /* glsl */ `
  uniform sampler2D uHex;
  uniform vec3 uBall;
  uniform float uTile;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    float line = texture2D(uHex, vUv / uTile).r;
    vec3 tint = mix(vec3(0.30, 0.60, 1.45), vec3(1.42, 0.50, 0.16), smoothstep(-28.0, 28.0, vWorld.z));
    vec3 toEye = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - abs(dot(normalize(vNormal), toEye)), 3.0);
    float dBall = distance(vWorld, uBall);
    float nearBall = exp(-dBall * dBall / 16.0);
    float lift = mix(0.55, 1.0, smoothstep(21.0, 4.0, vWorld.y));
    float glow = line * (0.035 + 0.035 * lift + 0.42 * nearBall);
    vec3 col = tint * glow + tint * (fres * 0.10 + 0.006);
    gl_FragColor = vec4(col, 1.0);
  }
`

/** Champions Field (Day), assembled from the game's own CS_Day packages. */
export function ChampionsField({ url = MODEL, replay, playback }: { url?: string; replay?: Replay; playback?: Playback }) {
  const { scene } = useGLTF(url)
  const [pattern, mask, grain, grainMask, blades, light, forcefield] = useTexture([
    GRASS_PATTERN, GRASS_MASK, GRASS_GRAIN, GRASS_GRAIN_MASK, GRASS_BLADES, GRASS_LIGHT, FORCEFIELD_HEX,
  ])
  useMemo(() => {
    for (const texture of [pattern, mask, grain, grainMask, blades, light, forcefield]) {
      texture.flipY = false
      texture.colorSpace = NoColorSpace
      texture.needsUpdate = true
    }
    for (const texture of [pattern, mask, light]) {
      texture.wrapS = texture.wrapT = ClampToEdgeWrapping
      texture.anisotropy = 8
    }
    for (const texture of [grain, grainMask]) {
      texture.wrapS = texture.wrapT = RepeatWrapping
      texture.anisotropy = 8
    }
    blades.wrapS = blades.wrapT = RepeatWrapping
    blades.anisotropy = 4
    prepareChampionsScene(scene, pattern, mask, grain, grainMask, blades, light)
  }, [scene, pattern, mask, grain, grainMask, blades, light])
  return (
    <>
      <primitive object={scene} />
      {replay && playback && <Forcefield replay={replay} playback={playback} hex={forcefield} />}
    </>
  )
}

useGLTF.preload(MODEL)
useTexture.preload(GRASS_PATTERN)
useTexture.preload(GRASS_MASK)
useTexture.preload(GRASS_GRAIN)
useTexture.preload(GRASS_GRAIN_MASK)
useTexture.preload(GRASS_BLADES)
useTexture.preload(GRASS_LIGHT)
useTexture.preload(FORCEFIELD_HEX)
