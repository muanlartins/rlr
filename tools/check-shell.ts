// node_modules/.bin/jiti tools/check-shell.ts
import assert from "node:assert/strict"
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three"
import { arenaShell } from "../src/scene/shell"

const { walls, ramps } = arenaShell(() => 1)
const material = new MeshBasicMaterial()
const glass = new Mesh(walls, material)
const side = new Mesh(ramps[0], material)
const right = new Vector3(1, 0, 0)
for (const [mesh, y] of [[glass, 8], [glass, 19], [side, 1]] as const) {
  const inside = new Raycaster(new Vector3(0, y, 0.37), right)
  assert.equal(inside.intersectObject(mesh).length, 1)
  const outside = new Raycaster(new Vector3(44, y, 0.37), right.clone().negate(), 0, 12)
  assert.equal(outside.intersectObject(mesh).length, 0)
}
for (const ramp of ramps) {
  const normals = ramp.attributes.normal
  for (let i = 0; i < normals.count; i++) assert.ok(normals.getY(i) >= 0)
}
console.log("Ramps, walls and ceiling face the pitch, clear from outside")
