// Builds public/models from the source models in assets-src (see tools/rl/extract.py,
// which builds the cars, ball and boost textures from Rocket League's own game files
// with UE Viewer).
// Cars keep their wheels as separate nodes, so the player can spin and steer them.
// The repainted backdrop (stadium.glb) is rebuilt from assets-src/champions_field.glb
// when present; otherwise the committed glb stays.
// Champions Field (Day), the game's own arena, is built from
// assets-src/champions_field_day.glb (pnpm extract --arena).
import { NodeIO } from "@gltf-transform/core"
import { ALL_EXTENSIONS } from "@gltf-transform/extensions"
import { dedup, flatten, join, meshopt, prune, simplify, textureCompress, weld } from "@gltf-transform/functions"
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer"
import { existsSync, mkdirSync, readdirSync } from "node:fs"
import sharp from "sharp"

const SRC = "assets-src"
const OUT = "public/models"

/** Parts of the stadium model that make up its pitch, replaced by our own. */
const PITCH = ["play_lambert1", "play_Glassdome1", "playOuter1"]

await MeshoptEncoder.ready
await MeshoptDecoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder })

async function car(name) {
  const doc = await io.read(`${SRC}/${name}.glb`)
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [2048, 2048], quality: 90 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  )
  await io.write(`${OUT}/${name}.glb`, doc)
}

async function pads() {
  if (!existsSync(`${SRC}/boost_pad.glb`)) {
    console.log("pads: assets-src/boost_pad.glb absent, keeping public/models/boost_pad.glb")
    return
  }
  const doc = await io.read(`${SRC}/boost_pad.glb`)
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 90 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  )
  await io.write(`${OUT}/boost_pad.glb`, doc)
}

async function ball() {
  const doc = await io.read(`${SRC}/ball.glb`)
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [2048, 2048], quality: 90 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  )
  await io.write(`${OUT}/ball.glb`, doc)
}

async function stadium() {
  const source = `${SRC}/champions_field.glb`
  if (!existsSync(source)) {
    console.log("stadium: assets-src/champions_field.glb absent, keeping public/models/stadium.glb")
    return
  }
  const doc = await io.read(source)
  const root = doc.getRoot()
  for (const texture of root.listTextures()) texture.dispose()
  for (const node of root.listNodes()) {
    const material = node.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName() ?? ""
    if (PITCH.some((part) => material.startsWith(part))) node.dispose()
  }
  await doc.transform(
    dedup(),
    flatten(),
    join({ keepNamed: false }),
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.0005 }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  )
  await io.write(`${OUT}/stadium.glb`, doc)
}

async function champions() {
  const source = `${SRC}/champions_field_day.glb`
  if (!existsSync(source)) {
    console.log("champions: assets-src/champions_field_day.glb absent, keeping public/models/champions-field-day.glb")
    return
  }
  const doc = await io.read(source)
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [1024, 1024], quality: 84 }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  )
  await io.write(`${OUT}/champions-field-day.glb`, doc)
}

mkdirSync(OUT, { recursive: true })
await car("octane")
await car("fennec")
await ball()
await pads()
await stadium()
await champions()

// Extra textures the viewer reads directly (paint masks, boost noise).
const extras = `${SRC}/textures`
if (existsSync(extras)) {
  for (const file of readdirSync(extras)) {
    if (!file.endsWith(".webp")) continue
    await sharp(`${extras}/${file}`).webp({ quality: 92 }).toFile(`${OUT}/${file}`)
  }
}
