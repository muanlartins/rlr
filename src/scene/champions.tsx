import { useGLTF } from "@react-three/drei"
import { useMemo } from "react"
import { DoubleSide, Mesh, MeshStandardMaterial, type Object3D } from "three"

const MODEL = `${import.meta.env.BASE_URL}models/champions-field-day.glb`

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
const TEAM_STRIPS = /:(TC_FieldTrimGlow|TC_AdTrimGlow|CS_LCD_glow_MAT)/

/** Team-coloured paint for the mown grass, with the painted boxes in front of each goal. */
function patchGrass(material: MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    worldVarying(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float arenaZone = smoothstep(27.0, 36.0, abs(vArenaWorld.z));
      float arenaSide = ${TEAM_SIDE};
      float arenaLum = dot(diffuseColor.rgb, vec3(0.25, 0.55, 0.20));
      vec3 arenaGreen = diffuseColor.rgb * vec3(0.72, 1.42, 0.62);
      vec3 arenaTeam = arenaLum * mix(vec3(1.6, 3.4, 8.5), vec3(9.0, 2.7, 0.5), arenaSide);
      diffuseColor.rgb = mix(arenaGreen, arenaTeam, arenaZone * 0.90) * 1.15;`,
    )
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

/** Applies the viewer's material patches to the arena scene (in place). */
export function prepareChampionsScene(scene: Object3D) {
  scene.traverse((part) => {
    const mesh = part as Mesh
    if (!mesh.isMesh) return
    // The arena does not cast the dynamic sun shadow: the cars and ball do.
    mesh.castShadow = false
    mesh.receiveShadow = true
    const material = mesh.material as MeshStandardMaterial
    const name = material.name ?? ""
    if (GRASS.test(name)) {
      patchGrass(material)
    } else if (TRIM_GLOW.test(name) && material.emissiveMap) {
      patchTeamGlow(material, 1.7)
    } else if (TEAM_STRIPS.test(name)) {
      patchTeamGlow(material, 1.5)
    }
    if (material.transparent) {
      material.depthWrite = false
      material.side = DoubleSide
    }
    material.needsUpdate = true
  })
}

/** Champions Field (Day), assembled from the game's own CS_Day packages. */
export function ChampionsField({ url = MODEL }: { url?: string }) {
  const { scene } = useGLTF(url)
  useMemo(() => prepareChampionsScene(scene), [scene])
  return <primitive object={scene} />
}

useGLTF.preload(MODEL)
