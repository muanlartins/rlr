/**
 * Written by `pnpm rotations` (tools/rotation): the quickest keys found to
 * each destination, without air roll (plain) and with it. A plan's holds are
 * [pitch, yaw, roll, ticks], one after another, then every key let go;
 * `arrive` is the tick it's there to stay.
 */
export interface Recipe {
  arrive: number
  plan: [number, number, number, number][]
}

export const RECIPES: Record<string, { plain: Recipe; roll: Recipe }> = {
  "up": { plain: { arrive: 68, plan: [[1, 0, 0, 43], [-1, 0, 0, 41]] }, roll: { arrive: 68, plan: [[1, 0, 0, 43], [-1, 0, 0, 41]] } },
  "aim-right": { plain: { arrive: 78, plan: [[0, 1, 0, 51], [0, -1, 0, 50]] }, roll: { arrive: 61, plan: [[-1, 1, -1, 22], [-1, 1, 0, 19], [1, -1, 1, 40]] } },
  "aim-high-right": { plain: { arrive: 67, plan: [[1, 1, 0, 36], [-1, 0, 0, 32], [0, -1, 0, 22]] }, roll: { arrive: 60, plan: [[1, 1, 0, 40], [-1, -1, 1, 38]] } },
  "turn-right": { plain: { arrive: 78, plan: [[0, 1, 0, 51], [0, -1, 0, 50]] }, roll: { arrive: 78, plan: [[0, 1, 0, 51], [0, -1, 0, 50]] } },
  "back": { plain: { arrive: 120, plan: [[0, -1, 0, 71], [0, 1, 0, 70]] }, roll: { arrive: 120, plan: [[0, -1, 0, 71], [0, 1, 0, 70]] } },
  "wall": { plain: { arrive: 211, plan: [[-1, 1, 0, 62], [-1, -1, 0, 52]] }, roll: { arrive: 43, plan: [[0, 0, -1, 42], [0, 0, 1, 13]] } },
}
