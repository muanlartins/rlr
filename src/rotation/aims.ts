/**
 * Written by `pnpm aims` (tools/rotation/aim-map.ts): the ticks it takes,
 * from level and still, to swing the nose 90° one way and hold it there
 * (within 6°, until still), by which way in the car's own frame (degrees: 0
 * towards the roof, 90 to the right, 180 towards the floor; to the left is the
 * mirror), without air roll, with free air roll and with directional; `held`
 * with directional air roll held the whole time (the quicker of left and right).
 */
import type { Way } from "./flight"

export const AIMS: [number, Record<Way | "held", number>][] = [
  [0, { plain: 68, free: 66, directional: 61, held: 83 }],
  [15, { plain: 73, free: 65, directional: 60, held: 86 }],
  [30, { plain: 63, free: 62, directional: 61, held: 82 }],
  [36, { plain: 60, free: 60, directional: 60, held: 81 }],
  [45, { plain: 67, free: 67, directional: 60, held: 82 }],
  [60, { plain: 85, free: 69, directional: 60, held: 80 }],
  [75, { plain: 77, free: 70, directional: 62, held: 81 }],
  [90, { plain: 78, free: 75, directional: 61, held: 100 }],
  [105, { plain: 77, free: 70, directional: 62, held: 81 }],
  [120, { plain: 85, free: 69, directional: 60, held: 80 }],
  [135, { plain: 67, free: 67, directional: 60, held: 82 }],
  [150, { plain: 63, free: 62, directional: 61, held: 82 }],
  [165, { plain: 73, free: 65, directional: 60, held: 86 }],
  [180, { plain: 68, free: 66, directional: 61, held: 83 }],
]
