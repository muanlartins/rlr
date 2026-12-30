// Bakes the helper textures the browser arena needs from raw CS_Day exports:
//  - cs_trim01_base.webp / cs_trim01_emit.webp: Champions Field's RGB trim mask
//    (R -> shaded metal, B -> greyscale glow tinted by team half in the viewer)
//  - crowd_person.webp: a tiny spectator silhouette, tinted per card by vertex colour
//  - textures/noise_clouds.webp: the game's cloud noise, used by the sky shader
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import sharp from "sharp"

const raw = process.argv[2] ?? "assets-src/raw"
const texDir = process.argv[3] ?? "assets-src/tex"
const extrasDir = process.argv[4] ?? "assets-src/textures"
mkdirSync(texDir, { recursive: true })
mkdirSync(extrasDir, { recursive: true })

async function bakeTrim() {
  const src = join(raw, "cs_grounds/CS_Day_Grounds/Texture2D/CS_Trim_01_D.png")
  if (!existsSync(src)) {
    console.log("arena bake: no trim mask at", src)
    return
  }
  const { data, info } = await sharp(src).raw().toBuffer({ resolveWithObject: true })
  const W = info.width, H = info.height, C = info.channels
  const base = Buffer.alloc(W * H * 3), emit = Buffer.alloc(W * H * 3)
  const primary = [0.24, 0.23, 0.30], secondary = [0.30, 0.33, 0.40]
  for (let i = 0; i < W * H; i++) {
    const r = data[i * C] / 255, b = data[i * C + 2] / 255
    const shade = 0.55 + 0.75 * r
    for (let k = 0; k < 3; k++) {
      base[i * 3 + k] = Math.max(0, Math.min(255, Math.round(255 * shade * (primary[k] * r + secondary[k] * (1 - r)))))
    }
    const glow = Math.round(255 * Math.pow(b, 1.15))
    emit[i * 3] = emit[i * 3 + 1] = emit[i * 3 + 2] = glow
  }
  await sharp(base, { raw: { width: W, height: H, channels: 3 } }).resize(1024, 1024).webp({ quality: 86 }).toFile(join(texDir, "cs_trim01_base.webp"))
  await sharp(emit, { raw: { width: W, height: H, channels: 3 } }).resize(1024, 1024).webp({ quality: 86 }).toFile(join(texDir, "cs_trim01_emit.webp"))
}

async function bakeStairs() {
  const src = join(raw, "cs_oob2/CS_Day_OOB2/Texture2D/Stairs_Pack.png")
  if (!existsSync(src)) return
  const { data, info } = await sharp(src).raw().toBuffer({ resolveWithObject: true })
  const C = info.channels
  const out = Buffer.alloc(info.width * info.height * 3)
  for (let i = 0; i < info.width * info.height; i++) {
    const r = data[i * C] / 255, g = data[i * C + 1] / 255, b = data[i * C + 2] / 255
    const lum = 0.34 + 0.5 * r + 0.42 * g
    const seat = 0.06 * b
    out[i * 3] = Math.round(255 * Math.min(1, 0.235 * lum + seat * 0.8))
    out[i * 3 + 1] = Math.round(255 * Math.min(1, 0.255 * lum + seat * 0.9))
    out[i * 3 + 2] = Math.round(255 * Math.min(1, 0.325 * lum + seat * 1.2))
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 88 }).toFile(join(texDir, "cs_stairs_base.webp"))
}

async function bakeCrowd() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <g fill="#ffffff">
      <circle cx="32" cy="20" r="9"/>
      <path d="M14 60 C14 42 22 34 32 34 C42 34 50 42 50 60 Z"/>
      <rect x="10" y="40" width="8" height="22" rx="4"/>
      <rect x="46" y="40" width="8" height="22" rx="4"/>
    </g>
  </svg>`
  await sharp(Buffer.from(svg)).webp({ quality: 90 }).toFile(join(texDir, "crowd_person.webp"))
}

async function bakeSky() {
  const src = join(raw, "cs_p/Startup/Texture2D/NoiseClouds.png")
  if (!existsSync(src)) {
    console.log("arena bake: no cloud noise at", src)
    return
  }
  await sharp(src).removeAlpha().resize(1024, 1024).webp({ quality: 88 }).toFile(join(extrasDir, "noise_clouds.webp"))
}

// The wall force field's hex lattice: the game's ForcefieldHex line mesh, reduced to 512 px so the wall shell
// (scene/champions.tsx) can tile it in world space; kept thin like the source so close-up walls read as a fine mesh.
async function bakeForcefield() {
  const src = join(raw, "cs_p/CS_Day_P/Texture2D/ForcefieldHex.png")
  if (!existsSync(src)) return
  await sharp(src).greyscale().resize(512, 512).webp({ quality: 92 }).toFile(join(extrasDir, "forcefield_hex.webp"))
}

await bakeTrim()
await bakeStairs()
await bakeCrowd()
await bakeSky()
await bakeForcefield()
console.log("arena bake: done")
