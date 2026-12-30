// Batch-convert textures for the extraction pipeline.
// Usage: node tools/rl/tex.mjs manifest.json
// manifest: [{ "src": "...png", "dst": "...webp", "size": 1024, "quality": 85, "square": false, "dropAlpha": false, "alphaOnly": false, "alphaToRgb": null }]
import { readFileSync, mkdirSync, existsSync, statSync } from "node:fs"
import { dirname } from "node:path"
import sharp from "sharp"

const manifest = JSON.parse(readFileSync(process.argv[2], "utf8"))
let done = 0
for (const item of manifest) {
  if (existsSync(item.dst) && statSync(item.dst).mtimeMs >= statSync(item.src).mtimeMs) continue
  mkdirSync(dirname(item.dst), { recursive: true })
  const size = item.size ?? 1024
  let img = sharp(item.src)
  if (item.alphaOnly) {
    // The mask in a PNG's alpha channel as a grey RGB image. Lossy WebP drops RGB under transparent pixels
    // (libwebp rewrites them), so an RGBA texture can't carry both colour and a mask; split them into two files.
    const { data, info } = await sharp(item.src).raw().toBuffer({ resolveWithObject: true })
    const step = info.channels
    if (step === 4 || step === 2) {
      const n = info.width * info.height
      const rgb = Buffer.alloc(n * 3)
      for (let i = 0; i < n; i++) {
        const v = data[i * step + step - 1]
        rgb[i * 3] = v
        rgb[i * 3 + 1] = v
        rgb[i * 3 + 2] = v
      }
      img = sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } })
    }
  }
  if (item.alphaToRgb) {
    // A pack map whose alpha channel is an emissive mask (e.g. the Fennec chassis lights): bake it tinted.
    const { data, info } = await sharp(item.src).raw().toBuffer({ resolveWithObject: true })
    if (info.channels === 4) {
      const n = info.width * info.height
      const rgb = Buffer.alloc(n * 3)
      const [r, g, b] = item.alphaToRgb
      for (let i = 0; i < n; i++) {
        const a = data[i * 4 + 3] / 255
        rgb[i * 3] = Math.round(a * r * 255)
        rgb[i * 3 + 1] = Math.round(a * g * 255)
        rgb[i * 3 + 2] = Math.round(a * b * 255)
      }
      img = sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } })
    }
  }
  if (item.dropAlpha) {
    // libvips premultiplies RGBA while resizing; keep the raw RGB of the game's mask/normal textures.
    const { data, info } = await sharp(item.src).raw().toBuffer({ resolveWithObject: true })
    if (info.channels === 4) {
      const rgb = Buffer.alloc(info.width * info.height * 3)
      for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
        rgb[j] = data[i]
        rgb[j + 1] = data[i + 1]
        rgb[j + 2] = data[i + 2]
      }
      img = sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } })
    } else if (info.channels === 2) {
      const rgb = Buffer.alloc(info.width * info.height * 3)
      for (let i = 0, j = 0; i < data.length; i += 2, j += 3) rgb[j] = rgb[j + 1] = rgb[j + 2] = data[i]
      img = sharp(rgb, { raw: { width: info.width, height: info.height, channels: 3 } })
    }
  }
  if (item.square) img = img.resize(size, size, { fit: "cover" })
  else img = img.resize(size, size, { fit: "inside", withoutEnlargement: true })
  await img.webp({ quality: item.quality ?? 85 }).toFile(item.dst)
  done++
}
if (done) console.log(`tex: converted ${done} textures`)
