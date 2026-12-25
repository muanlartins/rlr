import { Line } from "@react-three/drei"
import { useThree } from "@react-three/fiber"
import { useMemo } from "react"
import { CanvasTexture, DataTexture, DoubleSide, MeshStandardMaterial, RepeatWrapping, RGBAFormat, Shape, SRGBColorSpace, Vector2 } from "three"
import { detailed } from "./detail"
import { BACK, CEILING, GOAL, PADS, SIDE, TEAMS } from "./field"
import { glow } from "./look"
import { arenaShell, type Shell } from "./shell"

/** The glass's light: strong by the floor, faint at the ceiling, as the game's lit from below. */
const wallAlpha = (height: number) => 0.08 + 0.46 * Math.pow(Math.max(0, 1 - height / CEILING), 1.6)

let made: Shell | undefined
/** The arena's curved shell, made once and shared by every canvas. */
const shell = () => (made ??= arenaShell(wallAlpha))

/**
 * Our own pitch, drawn to the game's exact measurements so the ball meets the
 * walls where the replay says it does: a striped floor with its markings,
 * glass walls traced by light, and the two goals.
 */
export function Pitch() {
  const floor = useMemo(() => new Shape(shell().floor.map(([x, z]) => ({ x, y: -z }) as never)), [])
  const sharpest = useThree((state) => state.gl.capabilities.getMaxAnisotropy())
  const markings = useMemo(() => drawMarkings(sharpest), [sharpest])
  const blades = useMemo(() => grass(sharpest), [sharpest])
  // Turf: blades in relief (a normal map) and in colour, fibre by fibre; a faint grain over the paint so the stripes
  // aren't flat; and the stripes catching the light by which way they were mown. Grass hardly mirrors anything: at full
  // strength the environment's reflection washed the turf out to a pale teal at grazing angles.
  const turf = useMemo(
    () =>
      detailed(new MeshStandardMaterial({ map: markings, normalMap: blades.normal, normalScale: new Vector2(0.9, 0.9), roughness: 0.92, envMapIntensity: 0.35 }), {
        scale: 0.6,
        amount: 0.07,
        rough: 0.06,
        sheen: 0.09,
        fibres: { map: blades.colour, every: GRASS_TILE, amount: 0.32 },
      }),
    [markings, blades],
  )

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow material={turf}>
        <shapeGeometry args={[floor]} />
      </mesh>
      <Walls />
      <Goal team={0} />
      <Goal team={1} />
    </group>
  )
}

/**
 * The arena's shell, curved as the game's: the floor ramps, with a lattice bending up them;
 * the glass walls with their rounded corners and the ceiling ramp, the lattice fading upwards; light along the ramps'
 * top edge and faint lines where the ceiling curves.
 */
function Walls() {
  const { ramps, walls, lines } = shell()
  const rampLattice = useMemo(() => lattice({ every: 3, line: "rgba(133, 167, 255, 1)", width: 4 }), [])
  const wallLattice = useMemo(() => lattice({ every: 3, line: "rgba(133, 167, 255, 1)", width: 3, fill: "rgba(133, 167, 255, 0.09)" }), [])
  const ramp = useMemo(
    () => detailed(new MeshStandardMaterial({ color: "#14245a", roughness: 0.7, metalness: 0.1 }), { scale: 0.35, amount: 0.18, rough: 0.12 }),
    [],
  )

  return (
    <group>
      {ramps.map((geometry, index) => (
        <group key={index}>
          <mesh geometry={geometry} receiveShadow material={ramp} />
          <mesh geometry={geometry} renderOrder={1}>
            <meshBasicMaterial map={rampLattice} transparent opacity={0.3} depthWrite={false} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
        </group>
      ))}
      <mesh geometry={walls} renderOrder={2}>
        <meshBasicMaterial map={wallLattice} vertexColors transparent depthWrite={false} />
      </mesh>
      {lines.rampTop.map((points, index) => (
        <Line key={index} points={points} color={glow("#85a7ff", 3.2)} lineWidth={2} />
      ))}
      <Line points={lines.ceiling} color={glow("#85a7ff", 1.6)} lineWidth={1} transparent opacity={0.35} />
      <Line points={lines.top} color="#85a7ff" lineWidth={1} transparent opacity={0.25} />
    </group>
  )
}

/** A goal behind Blue's back wall (team 0) or Orange's. */
function Goal({ team }: { team: 0 | 1 }) {
  const { color } = TEAMS[team]
  const side = team === 0 ? -1 : 1
  const { halfWidth: w, height: h, depth } = GOAL
  const net = useMemo(() => lattice({ every: 0.68, line: "#ffffff", width: 8, fill: "rgba(255,255,255,0.18)" }), [])
  const mouth = side * BACK
  const back = side * (BACK + depth)
  const frame: [number, number, number][] = [
    [-w, 0, mouth], [-w, h, mouth], [w, h, mouth], [w, 0, mouth],
  ]
  const box: [number, number, number][] = [
    [-w, h, mouth], [-w, h, back], [w, h, back], [w, h, mouth], [w, h, back], [w, 0, back], [-w, 0, back], [-w, h, back],
  ]
  return (
    <group>
      {/* Put the posts outside the playing volume, leaving the measured opening clear. */}
      {[-1, 1].map((sign) => (
        <mesh key={sign} position={[sign * (w + 0.14), h / 2, mouth]}>
          <cylinderGeometry args={[0.14, 0.14, h, 16]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} metalness={0.45} roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, h + 0.14, mouth]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.14, 0.14, w * 2 + 0.56, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.6} metalness={0.45} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.005, side * (BACK + depth / 2)]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w * 2, depth]} />
        <meshStandardMaterial color={TEAMS[team].deep} roughness={0.9} />
      </mesh>
      {[
        { position: [0, h / 2, back], rotation: [0, 0, 0], size: [w * 2, h] },
        { position: [0, h, side * (BACK + depth / 2)], rotation: [Math.PI / 2, 0, 0], size: [w * 2, depth] },
        { position: [-w, h / 2, side * (BACK + depth / 2)], rotation: [0, Math.PI / 2, 0], size: [depth, h] },
        { position: [w, h / 2, side * (BACK + depth / 2)], rotation: [0, Math.PI / 2, 0], size: [depth, h] },
      ].map(({ position, rotation, size }, index) => (
        <mesh key={index} position={position as never} rotation={rotation as never}>
          <planeGeometry args={size as never} onUpdate={(geometry) => {
            const { position, uv } = geometry.attributes
            for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i), position.getY(i))
            uv.needsUpdate = true
          }} />
          <meshBasicMaterial map={net} color={color} transparent opacity={0.72} side={DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      <Line points={frame} color={glow(color, 3.4)} lineWidth={2.5} />
      <Line points={box} color={color} lineWidth={1.5} transparent opacity={0.7} />
      <Line points={[[-w, 0.03, mouth], [w, 0.03, mouth]]} color={glow(color, 2.6)} lineWidth={3} />
    </group>
  )
}

/**
 * The identity's lattice (lines at 45°, one diamond per tile) as a repeating texture, a tile every `every` metres on
 * geometry whose UVs are in metres.
 */
function lattice({ every, line, width, fill }: { every: number; line: string; width: number; fill?: string }) {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const g = canvas.getContext("2d")!
  if (fill) {
    g.fillStyle = fill
    g.fillRect(0, 0, size, size)
  }
  g.strokeStyle = line
  g.lineWidth = width
  // Both diagonals, and their copies across the corners so the lines meet the next tile's.
  for (const [ax, ay, bx, by] of [
    [0, 0, size, size],
    [size, 0, 0, size],
    [-size, 0, size, 2 * size],
    [0, -size, 2 * size, size],
  ]) {
    g.beginPath()
    g.moveTo(ax, ay)
    g.lineTo(bx, by)
    g.stroke()
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  texture.repeat.set(1 / every, 1 / every)
  return texture
}

/**
 * The floor's paint, drawn on a canvas that spans the pitch: mown stripes,
 * each half washed in its team's colour, and the lines.
 */
function drawMarkings(anisotropy: number) {
  // Sharp lines up close (a 25 cm line is 8 pixels): ~2600 × 3300, ~46 MB on the GPU with its mipmaps.
  const scale = 32 // pixels per metre
  const [width, height] = [SIDE * 2 * scale, BACK * 2 * scale]
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext("2d")!
  const px = (metres: number) => metres * scale
  // Canvas y runs from Blue's end (top) to Orange's (bottom).
  const at = (x: number, z: number) => [px(x + SIDE), px(z + BACK)] as const

  g.fillStyle = "#237563"
  g.fillRect(0, 0, width, height)
  const stripes = 14
  for (let i = 0; i < stripes; i++) {
    if (i % 2) continue
    g.fillStyle = "#1c635c"
    g.fillRect(0, (height / stripes) * i, width, height / stripes)
  }
  for (const [team, from, to] of [[0, 0, height / 2], [1, height, height / 2]] as const) {
    const wash = g.createLinearGradient(0, from, 0, to)
    wash.addColorStop(0, `${TEAMS[team].color}8c`)
    wash.addColorStop(0.45, `${TEAMS[team].color}20`)
    wash.addColorStop(1, `${TEAMS[team].color}00`)
    g.fillStyle = wash
    g.fillRect(0, Math.min(from, to), width, height / 2)
  }

  // More colour around the boxes and in the corners, without obscuring the midfield.
  for (const team of [0, 1] as const) {
    const { color } = TEAMS[team]
    g.save()
    g.translate(...at(0, team === 0 ? -BACK : BACK))
    if (team === 1) g.scale(1, -1)
    g.fillStyle = color + "44"
    g.fillRect(-px(15), 0, px(30), px(12))
    g.strokeStyle = color + "ea"
    g.lineWidth = px(0.65)
    g.beginPath()
    g.moveTo(-px(37.6), px(BACK))
    g.lineTo(-px(37.6), px(13))
    g.lineTo(-px(27), px(2.4))
    g.lineTo(-px(9), px(2.4))
    g.moveTo(px(37.6), px(BACK))
    g.lineTo(px(37.6), px(13))
    g.lineTo(px(27), px(2.4))
    g.lineTo(px(9), px(2.4))
    g.stroke()
    g.lineWidth = px(0.28)
    g.setLineDash([px(0.24), px(0.26)])
    g.beginPath()
    g.arc(0, px(BACK), px(10.8), Math.PI, 2 * Math.PI)
    g.stroke()
    g.restore()
  }

  // A soft shadow where the floor meets the walls, for the corner's depth.
  g.save()
  g.beginPath()
  shell().floor.forEach(([x, z], index) => (index ? g.lineTo(...at(x, z)) : g.moveTo(...at(x, z))))
  g.closePath()
  g.clip()
  g.filter = `blur(${px(2.5)}px)`
  g.strokeStyle = "rgba(0, 4, 20, 0.7)"
  g.lineWidth = px(5)
  g.stroke()
  g.restore()

  g.strokeStyle = "rgba(223, 242, 255, 0.74)"
  g.lineWidth = px(0.25)
  const line = (points: [number, number][]) => {
    g.beginPath()
    points.forEach(([x, z], index) => (index ? g.lineTo(...at(x, z)) : g.moveTo(...at(x, z))))
    g.stroke()
  }
  line([[-SIDE, 0], [SIDE, 0]])
  g.beginPath()
  g.arc(...at(0, 0), px(9.5), 0, Math.PI * 2)
  g.stroke()
  g.beginPath()
  g.arc(...at(0, 0), px(0.6), 0, Math.PI * 2)
  g.fillStyle = "rgba(223, 242, 255, 0.74)"
  g.fill()
  for (const side of [-1, 1]) {
    const z = side * BACK
    line([[-GOAL.halfWidth - 6, z], [-GOAL.halfWidth - 6, z - side * 12], [GOAL.halfWidth + 6, z - side * 12], [GOAL.halfWidth + 6, z]])
    line([[-GOAL.halfWidth - 14, z], [-GOAL.halfWidth - 14, z - side * 22], [GOAL.halfWidth + 14, z - side * 22], [GOAL.halfWidth + 14, z]])
  }

  // Recessed metal pads stay on the turf when a pickup is gone.
  for (const { pos, big } of PADS) {
    g.beginPath()
    g.arc(...at(...pos), px(big ? 1.72 : 0.91), 0, Math.PI * 2)
    g.fillStyle = "#101e32"
    g.fill()
    g.strokeStyle = "#7495ac"
    g.lineWidth = px(0.09)
    g.stroke()
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = anisotropy
  // The floor's UVs are its own x and -z in metres; fit the canvas over them.
  texture.repeat.set(1 / (SIDE * 2), 1 / (BACK * 2))
  texture.offset.set(0.5, 0.5)
  return texture
}

/** The turf's blades repeat every this many metres. */
const GRASS_TILE = 2

/**
 * The turf's blades, tileable every GRASS_TILE metres at 2 mm a pixel: thousands of short strokes, each a blade leaning
 * its own way, drawn as heights; turned into a normal map (the relief the light catches) and a greyscale colour
 * (light tips, dark roots) for `detailed`'s fibres. Mipmapped, so the blades blend into an even tone with distance
 * instead of shimmering.
 */
function grass(anisotropy: number) {
  const size = 1024
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const g = canvas.getContext("2d", { willReadFrequently: true })!
  let seed = 378
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296
  g.fillStyle = "#555"
  g.fillRect(0, 0, size, size)
  g.lineCap = "round"
  for (let i = 0; i < 90000; i++) {
    const x = random() * size
    const y = random() * size
    // A blade 1–2.5 cm long, mostly upright on the picture (leaning along the mown stripes), 2–3 mm wide.
    const length = 5 + random() * 8
    const lean = (random() - 0.5) * 1.1
    const dx = Math.sin(lean) * length
    const dy = Math.cos(lean) * length
    const shade = 90 + random() * 165
    g.strokeStyle = `rgb(${shade}, ${shade}, ${shade})`
    g.lineWidth = 1 + random() * 1.3
    // Drawn again across each edge it crosses, so the tile has no seam.
    for (const [ox, oy] of [[0, 0], [-size, 0], [size, 0], [0, -size], [0, size]]) {
      if (ox && (x + ox < -16 || x + ox > size + 16)) continue
      if (oy && (y + oy < -16 || y + oy > size + 16)) continue
      g.beginPath()
      g.moveTo(x + ox, y + oy)
      g.lineTo(x + ox + dx, y + oy + dy)
      g.stroke()
    }
  }
  const height = g.getImageData(0, 0, size, size).data
  const at = (x: number, y: number) => height[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255
  const normals = new Uint8Array(size * size * 4)
  const strength = 2.2
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength
      const length = Math.hypot(nx, ny, 1)
      const i = (y * size + x) * 4
      normals[i] = ((nx / length) * 0.5 + 0.5) * 255
      normals[i + 1] = ((ny / length) * 0.5 + 0.5) * 255
      normals[i + 2] = ((1 / length) * 0.5 + 0.5) * 255
      normals[i + 3] = 255
    }
  const normal = new DataTexture(normals, size, size, RGBAFormat)
  const colour = new CanvasTexture(canvas)
  for (const texture of [normal, colour]) {
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.anisotropy = anisotropy
    texture.generateMipmaps = true
    texture.needsUpdate = true
  }
  // A DataTexture starts unfiltered (Nearest): filter it as the canvas is.
  normal.minFilter = colour.minFilter
  normal.magFilter = colour.magFilter
  // The floor's UVs are in metres.
  normal.repeat.setScalar(1 / GRASS_TILE)
  return { normal, colour }
}
