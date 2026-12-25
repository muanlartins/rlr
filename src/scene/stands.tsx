import { useMemo } from "react"
import { BoxGeometry, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, MathUtils, Matrix4, RepeatWrapping, SRGBColorSpace } from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

/**
 * Fill the gap between the glass and the far stands. Each tier folds from the LED fascia into
 * the bank of seats, with a strip of lights along the top. One mesh for the whole lower bowl.
 */
export function Stands() {
  const geometry = useMemo(bowl, [])
  const map = useMemo(crowd, [])
  const banks = useMemo(floodlights, [])
  return (
    <group>
      <mesh geometry={geometry}>
        <meshBasicMaterial map={map} vertexColors />
      </mesh>
      <mesh geometry={banks}>
        <meshBasicMaterial vertexColors />
      </mesh>
    </group>
  )
}

function bowl() {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const colors: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const segments = 192
  const blue = new Color("#659aff")
  const orange = new Color("#ff9950")
  const accent = new Color()
  // Distance out, height, texture row. Separate sections keep the white lights off the coloured fascia.
  const profile = [[0, 0, 512], [0, 2, 432], [12, 10, 20], [12, 10.45, 0]]
  for (let tier = 0; tier < 2; tier++) {
    for (let row = 0; row < profile.length - 1; row++) {
      const base = positions.length / 3
      for (let j = 0; j <= segments; j++) {
        const angle = 2 * Math.PI * j / segments
        const x = Math.sin(angle), z = Math.cos(angle)
        accent.copy(blue).lerp(orange, MathUtils.smoothstep(z, -0.12, 0.12))
        for (let k = 0; k < 2; k++) {
          const [out, height, pixel] = profile[row + k]
          const offset = out + tier * 12
          positions.push(x * (63 + offset), height + tier * 10.45, z * (79 + offset))
          uv.push(1 - j / segments * (16 + 4 * tier) + tier * 0.5, 1 - pixel / 512)
          if (row === 0) colors.push(accent.r * 2.5, accent.g * 2.5, accent.b * 2.5)
          else if (row === 1) colors.push(0.46 + accent.r, 0.52 + accent.g, 0.72 + accent.b)
          else colors.push(3.5, 4, 5)
        }
        if (j < segments) {
          const a = base + j * 2
          indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
        }
      }
    }
  }
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3))
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  return geometry
}

/** Two blocks of seats, with stair lights between them. Fixed seed so cuts always match. */
function crowd() {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 512
  const g = canvas.getContext("2d")!
  let seed = 43
  const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296)
  g.fillStyle = "#060b1c"
  g.fillRect(0, 0, 1024, 512)
  const shirts = ["#243059", "#18284a", "#4a5788", "#182037", "#5576a0", "#8994a9", "#344273"]
  for (let row = 0; row < 18; row++) {
    const y = 31 + row * 22
    g.fillStyle = "#15213a"
    g.fillRect(0, y + 10, 1024, 5)
    for (let block = 0; block < 2; block++) {
      g.fillStyle = "#8297bb"
      g.fillRect(block * 512 + 4, y + 12, 24, 2)
      for (let seat = 0; seat < 26; seat++) {
        const x = block * 512 + 42 + 18 * seat + random() * 5
        const top = y + random() * 7
        g.fillStyle = shirts[Math.floor(random() * shirts.length)]
        g.fillRect(x, top, 14, 12)
        g.fillStyle = random() < 0.08 ? "#f7fbff" : "#435271"
        g.fillRect(x + 3, top - 6, 7, 7)
        if (random() < 0.09) {
          g.fillStyle = "#dae6ff"
          g.fillRect(x - 2, top - 9, 19, 3)
        }
      }
    }
  }
  g.fillStyle = "#c9e1ff"
  for (let x = 0; x < 1024; x += 64) g.fillRect(x, 6, 48, 7)
  g.fillStyle = "#8495ba"
  g.fillRect(0, 432, 1024, 4)
  g.fillRect(0, 502, 1024, 4)
  g.fillStyle = "#f4f5f7"
  g.font = "italic 900 54px sans-serif"
  g.textAlign = "center"
  g.fillText("RLR", 512, 489)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const x = 512 + side * (108 + i * 32)
      g.fillStyle = `rgba(235,245,255,${1 - i / 13})`
      g.beginPath()
      g.moveTo(x, 449)
      g.lineTo(x - side * 14, 469)
      g.lineTo(x, 489)
      g.lineTo(x + side * 14, 489)
      g.lineTo(x, 469)
      g.lineTo(x + side * 14, 449)
      g.fill()
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.anisotropy = 4
  return texture
}

/** Twelve banks of floodlights above the rim. Emissive faces in one draw, with no extra shadow maps. */
function floodlights() {
  const steel = new Color("#243863")
  const lamp = new Color("#d3e5ff").multiplyScalar(5)
  const parts: BoxGeometry[] = []
  function box(w: number, h: number, d: number, x: number, y: number, z: number, colour: Color, tilt = 0) {
    const part = new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z)
    const colors = new Float32BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, colour.r, colour.g, colour.b)
    part.setAttribute("color", colors)
    parts.push(part)
  }
  for (const x of [-4, 4]) box(0.55, 13, 0.55, x, 25, 0, steel)
  box(14, 3.6, 0.55, 0, 31, 0, steel, -0.34)
  for (let column = 0; column < 12; column++) {
    for (const y of [-1, 0, 1]) {
      box(0.77, 0.65, 0.14, (column - 5.5) * 1.1, 30.85 + y * 0.94, -0.36 - y * 0.33, lamp, -0.34)
    }
  }
  const bank = mergeGeometries(parts)
  const all = Array.from({ length: 12 }, (_, i) => {
    const angle = Math.PI * (i + 0.5) / 6
    const matrix = new Matrix4().makeRotationY(angle)
    matrix.setPosition(89 * Math.sin(angle), 0, 105 * Math.cos(angle))
    return bank.clone().applyMatrix4(matrix)
  })
  return mergeGeometries(all)
}
