/**
 * Written by `pnpm marks` (tools/rotation/marks.ts): the quickest keys found,
 * from level and still, to put the nose on a mark `delta` degrees off it,
 * `psi` degrees around it (seen from behind, clockwise from the roof; the left
 * is the mirror, yaw and roll the other way), and stop there. A plan is holds
 * of [pitch, yaw, roll, ticks], then every key let go; `arrive` is the tick
 * from which the nose stays within 6°, and it comes to rest within 1.5°.
 * With directional air roll everywhere; without air roll too at 90°.
 */
export interface Plan {
  arrive: number
  plan: [number, number, number, number][]
}

export interface Mark {
  delta: number
  psi: number
  directional: Plan
  plain?: Plan
}

export const TOLERANCE = 6

export const MARKS: Mark[] = [
  {
    delta: 30,
    psi: 0,
    directional: {
      arrive: 32,
      plan: [
        [1, 0, 0, 26],
        [-1, 0, 0, 28],
      ],
    },
  },
  {
    delta: 30,
    psi: 15,
    directional: {
      arrive: 30,
      plan: [
        [1, 1, -1, 24],
        [-1, -1, -1, 22],
      ],
    },
  },
  {
    delta: 30,
    psi: 30,
    directional: {
      arrive: 31,
      plan: [
        [1, 1, 0, 22],
        [-1, -1, 1, 24],
      ],
    },
  },
  {
    delta: 30,
    psi: 36,
    directional: {
      arrive: 29,
      plan: [
        [1, 1, 0, 24],
        [-1, -1, 0, 26],
      ],
    },
  },
  {
    delta: 30,
    psi: 45,
    directional: {
      arrive: 32,
      plan: [
        [1, 1, 0, 20],
        [0, 0, 1, 9],
        [-1, -1, 0, 16],
      ],
    },
  },
  {
    delta: 30,
    psi: 60,
    directional: {
      arrive: 29,
      plan: [
        [1, 1, 1, 24],
        [0, 0, -1, 2],
        [-1, -1, 0, 24],
      ],
    },
  },
  {
    delta: 30,
    psi: 75,
    directional: {
      arrive: 32,
      plan: [
        [1, 1, 1, 25],
        [-1, 0, 0, 4],
        [-1, -1, 0, 20],
      ],
    },
  },
  {
    delta: 30,
    psi: 90,
    directional: {
      arrive: 38,
      plan: [
        [0, 1, 0, 30],
        [0, -1, 0, 31],
      ],
    },
  },
  {
    delta: 30,
    psi: 105,
    directional: {
      arrive: 32,
      plan: [
        [-1, 1, -1, 25],
        [1, 0, 0, 4],
        [1, -1, 0, 20],
      ],
    },
  },
  {
    delta: 30,
    psi: 120,
    directional: {
      arrive: 29,
      plan: [
        [-1, 1, -1, 25],
        [0, -1, -1, 4],
        [1, -1, 1, 20],
      ],
    },
  },
  {
    delta: 30,
    psi: 135,
    directional: {
      arrive: 32,
      plan: [
        [-1, 1, 0, 20],
        [0, 0, -1, 9],
        [1, -1, -1, 16],
      ],
    },
  },
  {
    delta: 30,
    psi: 144,
    directional: {
      arrive: 29,
      plan: [
        [-1, 1, 0, 24],
        [1, -1, 0, 26],
      ],
    },
  },
  {
    delta: 30,
    psi: 150,
    directional: {
      arrive: 31,
      plan: [
        [-1, 1, 0, 22],
        [1, -1, -1, 24],
      ],
    },
  },
  {
    delta: 30,
    psi: 165,
    directional: {
      arrive: 30,
      plan: [
        [-1, 1, 1, 24],
        [1, -1, 1, 22],
      ],
    },
  },
  {
    delta: 30,
    psi: 180,
    directional: {
      arrive: 32,
      plan: [
        [-1, 0, 0, 26],
        [1, 0, 0, 28],
      ],
    },
  },
  {
    delta: 60,
    psi: 0,
    directional: {
      arrive: 48,
      plan: [
        [1, -1, 1, 16],
        [1, -1, 0, 16],
        [-1, 0, -1, 1],
        [-1, 1, 0, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 15,
    directional: {
      arrive: 47,
      plan: [
        [1, 1, 0, 16],
        [1, -1, -1, 1],
        [1, 1, -1, 20],
        [-1, -1, -1, 28],
      ],
    },
  },
  {
    delta: 60,
    psi: 30,
    directional: {
      arrive: 47,
      plan: [
        [1, 1, 0, 32],
        [1, -1, 1, 1],
        [-1, -1, -1, 36],
        [1, 1, -1, 4],
      ],
    },
  },
  {
    delta: 60,
    psi: 36,
    directional: {
      arrive: 47,
      plan: [
        [1, 1, 0, 32],
        [-1, -1, 0, 40],
        [1, 1, -1, 8],
      ],
    },
  },
  {
    delta: 60,
    psi: 45,
    directional: {
      arrive: 47,
      plan: [
        [1, 1, 0, 28],
        [1, 1, 1, 4],
        [-1, 0, 1, 5],
        [-1, -1, 1, 28],
      ],
    },
  },
  {
    delta: 60,
    psi: 60,
    directional: {
      arrive: 57,
      plan: [
        [1, 1, 0, 6],
        [1, 0, 1, 42],
        [-1, 0, 0, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 75,
    directional: {
      arrive: 49,
      plan: [
        [1, 1, 1, 16],
        [1, 1, 0, 16],
        [-1, -1, 1, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 90,
    directional: {
      arrive: 51,
      plan: [
        [-1, 1, -1, 28],
        [-1, 1, 0, 8],
        [0, 0, -1, 1],
        [1, -1, 0, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 105,
    directional: {
      arrive: 49,
      plan: [
        [-1, 1, -1, 16],
        [-1, 1, 0, 16],
        [1, -1, -1, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 120,
    directional: {
      arrive: 57,
      plan: [
        [-1, 1, 0, 6],
        [-1, 0, -1, 42],
        [1, 0, 0, 32],
      ],
    },
  },
  {
    delta: 60,
    psi: 135,
    directional: {
      arrive: 47,
      plan: [
        [-1, 1, 0, 28],
        [-1, 1, -1, 4],
        [1, 0, -1, 5],
        [1, -1, -1, 28],
      ],
    },
  },
  {
    delta: 60,
    psi: 144,
    directional: {
      arrive: 47,
      plan: [
        [-1, 1, 0, 32],
        [1, -1, 0, 40],
        [-1, 1, -1, 8],
      ],
    },
  },
  {
    delta: 60,
    psi: 150,
    directional: {
      arrive: 47,
      plan: [
        [-1, 1, 0, 32],
        [-1, -1, -1, 1],
        [1, -1, 1, 36],
        [-1, 1, 1, 4],
      ],
    },
  },
  {
    delta: 60,
    psi: 165,
    directional: {
      arrive: 47,
      plan: [
        [-1, 1, 0, 16],
        [-1, -1, 0, 1],
        [-1, 1, 1, 20],
        [1, -1, 1, 28],
      ],
    },
  },
  {
    delta: 60,
    psi: 180,
    directional: {
      arrive: 48,
      plan: [
        [-1, -1, -1, 16],
        [-1, -1, 0, 16],
        [0, 0, -1, 1],
        [1, 1, 0, 32],
      ],
    },
  },
  {
    delta: 90,
    psi: 0,
    directional: {
      arrive: 61,
      plan: [
        [1, -1, 1, 16],
        [1, -1, 0, 23],
        [-1, -1, 0, 1],
        [-1, 1, -1, 39],
      ],
    },
    plain: {
      arrive: 72,
      plan: [
        [1, 0, 0, 42],
        [-1, 0, 0, 40],
      ],
    },
  },
  {
    delta: 90,
    psi: 15,
    directional: {
      arrive: 61,
      plan: [
        [0, 1, -1, 1],
        [1, 1, -1, 19],
        [1, 1, 1, 22],
        [-1, -1, 0, 39],
      ],
    },
    plain: {
      arrive: 81,
      plan: [
        [1, 0, 0, 39],
        [0, 1, 0, 21],
        [-1, -1, 0, 21],
      ],
    },
  },
  {
    delta: 90,
    psi: 30,
    directional: {
      arrive: 61,
      plan: [
        [1, -1, 0, 1],
        [1, 1, 0, 37],
        [1, 1, 1, 2],
        [-1, -1, -1, 40],
      ],
    },
    plain: {
      arrive: 67,
      plan: [
        [1, 1, 0, 37],
        [0, -1, 0, 14],
        [-1, -1, 0, 24],
      ],
    },
  },
  {
    delta: 90,
    psi: 36,
    directional: {
      arrive: 63,
      plan: [
        [1, 1, 0, 38],
        [-1, 0, -1, 1],
        [-1, -1, 0, 37],
      ],
    },
    plain: {
      arrive: 63,
      plan: [
        [1, 1, 0, 38],
        [-1, 0, 0, 1],
        [-1, -1, 0, 37],
      ],
    },
  },
  {
    delta: 90,
    psi: 45,
    directional: {
      arrive: 60,
      plan: [
        [1, 1, 0, 40],
        [-1, -1, 1, 40],
        [0, 1, 1, 3],
      ],
    },
    plain: {
      arrive: 73,
      plan: [
        [1, 1, 0, 35],
        [-1, 0, 0, 31],
        [0, -1, 0, 22],
      ],
    },
  },
  {
    delta: 90,
    psi: 60,
    directional: {
      arrive: 60,
      plan: [
        [1, 1, 1, 20],
        [1, 1, -1, 21],
        [-1, -1, 0, 40],
      ],
    },
    plain: {
      arrive: 87,
      plan: [
        [1, 0, 0, 1],
        [0, 1, 0, 48],
        [1, -1, 0, 24],
        [-1, 0, 0, 1],
        [-1, -1, 0, 22],
      ],
    },
  },
  {
    delta: 90,
    psi: 75,
    directional: {
      arrive: 62,
      plan: [
        [1, 1, 1, 25],
        [1, 1, -1, 16],
        [-1, -1, 0, 40],
      ],
    },
    plain: {
      arrive: 84,
      plan: [
        [1, 1, 0, 13],
        [0, 1, 0, 35],
        [0, -1, 0, 47],
      ],
    },
  },
  {
    delta: 90,
    psi: 90,
    directional: {
      arrive: 63,
      plan: [
        [-1, 1, -1, 22],
        [-1, 1, 0, 18],
        [1, -1, 1, 40],
      ],
    },
    plain: {
      arrive: 81,
      plan: [
        [0, 1, 0, 50],
        [0, -1, 0, 50],
      ],
    },
  },
  {
    delta: 90,
    psi: 105,
    directional: {
      arrive: 62,
      plan: [
        [-1, 1, -1, 25],
        [-1, 1, 1, 16],
        [1, -1, 0, 40],
      ],
    },
    plain: {
      arrive: 84,
      plan: [
        [-1, 1, 0, 13],
        [0, 1, 0, 35],
        [0, -1, 0, 47],
      ],
    },
  },
  {
    delta: 90,
    psi: 120,
    directional: {
      arrive: 60,
      plan: [
        [-1, 1, -1, 20],
        [-1, 1, 1, 21],
        [1, -1, 0, 40],
      ],
    },
    plain: {
      arrive: 87,
      plan: [
        [-1, 0, 0, 1],
        [0, 1, 0, 48],
        [-1, -1, 0, 24],
        [1, 0, 0, 1],
        [1, -1, 0, 22],
      ],
    },
  },
  {
    delta: 90,
    psi: 135,
    directional: {
      arrive: 60,
      plan: [
        [-1, 1, 0, 40],
        [1, -1, -1, 40],
        [0, 1, -1, 3],
      ],
    },
    plain: {
      arrive: 73,
      plan: [
        [-1, 1, 0, 35],
        [1, 0, 0, 31],
        [0, -1, 0, 22],
      ],
    },
  },
  {
    delta: 90,
    psi: 144,
    directional: {
      arrive: 63,
      plan: [
        [-1, 1, 0, 38],
        [0, 0, 1, 1],
        [1, -1, 0, 37],
      ],
    },
    plain: {
      arrive: 63,
      plan: [
        [-1, 1, 0, 38],
        [1, 0, 0, 1],
        [1, -1, 0, 37],
      ],
    },
  },
  {
    delta: 90,
    psi: 150,
    directional: {
      arrive: 61,
      plan: [
        [-1, -1, 0, 1],
        [-1, 1, 0, 37],
        [-1, 1, -1, 2],
        [1, -1, 1, 40],
      ],
    },
    plain: {
      arrive: 67,
      plan: [
        [-1, 1, 0, 37],
        [0, -1, 0, 14],
        [1, -1, 0, 24],
      ],
    },
  },
  {
    delta: 90,
    psi: 165,
    directional: {
      arrive: 61,
      plan: [
        [0, 1, 1, 1],
        [-1, 1, 1, 19],
        [-1, 1, -1, 22],
        [1, -1, 0, 39],
      ],
    },
    plain: {
      arrive: 81,
      plan: [
        [-1, 0, 0, 39],
        [0, 1, 0, 21],
        [1, -1, 0, 21],
      ],
    },
  },
  {
    delta: 90,
    psi: 180,
    directional: {
      arrive: 61,
      plan: [
        [-1, -1, -1, 16],
        [-1, -1, 0, 23],
        [0, -1, -1, 2],
        [1, 1, 1, 39],
      ],
    },
    plain: {
      arrive: 72,
      plan: [
        [-1, 0, 0, 42],
        [1, 0, 0, 40],
      ],
    },
  },
  {
    delta: 120,
    psi: 0,
    directional: {
      arrive: 76,
      plan: [
        [1, -1, 1, 28],
        [1, -1, -1, 32],
        [-1, 1, 0, 36],
      ],
    },
  },
  {
    delta: 120,
    psi: 15,
    directional: {
      arrive: 72,
      plan: [
        [1, 1, 0, 45],
        [1, -1, 0, 1],
        [1, -1, -1, 2],
        [1, 1, -1, 7],
        [-1, -1, -1, 36],
      ],
    },
  },
  {
    delta: 120,
    psi: 30,
    directional: {
      arrive: 75,
      plan: [
        [1, 1, 0, 45],
        [-1, -1, 0, 1],
        [0, -1, 0, 16],
        [-1, -1, 0, 28],
      ],
    },
  },
  {
    delta: 120,
    psi: 36,
    directional: {
      arrive: 72,
      plan: [
        [1, 1, 0, 47],
        [-1, -1, 0, 48],
        [1, 1, -1, 4],
      ],
    },
  },
  {
    delta: 120,
    psi: 45,
    directional: {
      arrive: 75,
      plan: [
        [1, -1, 0, 2],
        [1, 1, 1, 8],
        [1, 1, 0, 40],
        [1, 0, -1, 1],
        [-1, -1, -1, 40],
      ],
    },
  },
  {
    delta: 120,
    psi: 60,
    directional: {
      arrive: 76,
      plan: [
        [1, 1, 1, 12],
        [1, -1, 0, 1],
        [1, 1, 0, 36],
        [-1, -1, -1, 40],
      ],
    },
  },
  {
    delta: 120,
    psi: 75,
    directional: {
      arrive: 89,
      plan: [
        [1, 1, 1, 44],
        [1, 0, -1, 1],
        [1, -1, -1, 24],
        [-1, 0, -1, 36],
      ],
    },
  },
  {
    delta: 120,
    psi: 90,
    directional: {
      arrive: 83,
      plan: [
        [-1, 1, 0, 1],
        [-1, 1, -1, 24],
        [-1, -1, 0, 28],
        [1, 0, -1, 44],
      ],
    },
  },
  {
    delta: 120,
    psi: 105,
    directional: {
      arrive: 89,
      plan: [
        [-1, 1, -1, 44],
        [-1, 0, 1, 1],
        [-1, -1, 1, 24],
        [1, 0, 1, 36],
      ],
    },
  },
  {
    delta: 120,
    psi: 120,
    directional: {
      arrive: 76,
      plan: [
        [-1, 1, -1, 12],
        [-1, -1, 0, 1],
        [-1, 1, 0, 36],
        [1, -1, 1, 40],
      ],
    },
  },
  {
    delta: 120,
    psi: 135,
    directional: {
      arrive: 75,
      plan: [
        [-1, -1, 0, 2],
        [-1, 1, -1, 8],
        [-1, 1, 0, 40],
        [-1, 0, 1, 1],
        [1, -1, 1, 40],
      ],
    },
  },
  {
    delta: 120,
    psi: 144,
    directional: {
      arrive: 72,
      plan: [
        [-1, 1, 0, 47],
        [1, -1, 0, 48],
        [-1, 1, 1, 4],
      ],
    },
  },
  {
    delta: 120,
    psi: 150,
    directional: {
      arrive: 75,
      plan: [
        [-1, 1, 0, 44],
        [-1, 1, 1, 1],
        [0, -1, 0, 16],
        [1, -1, 0, 28],
      ],
    },
  },
  {
    delta: 120,
    psi: 165,
    directional: {
      arrive: 72,
      plan: [
        [-1, 1, 0, 44],
        [-1, -1, 1, 1],
        [-1, -1, 0, 2],
        [-1, 1, 1, 8],
        [1, -1, 1, 36],
      ],
    },
  },
  {
    delta: 120,
    psi: 180,
    directional: {
      arrive: 76,
      plan: [
        [-1, -1, -1, 28],
        [-1, -1, 1, 32],
        [1, 1, 0, 36],
      ],
    },
  },
  {
    delta: 150,
    psi: 0,
    directional: {
      arrive: 88,
      plan: [
        [1, -1, 0, 60],
        [1, -1, 1, 1],
        [0, 1, 1, 17],
        [-1, 1, 0, 28],
      ],
    },
  },
  {
    delta: 150,
    psi: 15,
    directional: {
      arrive: 83,
      plan: [
        [1, 1, 0, 61],
        [-1, -1, -1, 43],
        [0, 0, 1, 33],
      ],
    },
  },
  {
    delta: 150,
    psi: 30,
    directional: {
      arrive: 86,
      plan: [
        [1, -1, 1, 1],
        [1, 1, 0, 56],
        [-1, 0, -1, 8],
        [-1, -1, 0, 36],
      ],
    },
  },
  {
    delta: 150,
    psi: 36,
    directional: {
      arrive: 83,
      plan: [
        [1, 1, 0, 58],
        [-1, -1, 0, 44],
      ],
    },
  },
  {
    delta: 150,
    psi: 45,
    directional: {
      arrive: 82,
      plan: [
        [1, 1, 0, 56],
        [1, 1, 1, 4],
        [-1, -1, 0, 44],
      ],
    },
  },
  {
    delta: 150,
    psi: 60,
    directional: {
      arrive: 85,
      plan: [
        [1, 1, 0, 60],
        [-1, -1, 1, 20],
        [-1, -1, -1, 24],
      ],
    },
  },
  {
    delta: 150,
    psi: 75,
    directional: {
      arrive: 86,
      plan: [
        [-1, 1, 1, 1],
        [1, 1, 0, 59],
        [-1, 1, 1, 3],
        [1, 1, 1, 2],
        [0, -1, 1, 16],
        [-1, -1, 1, 24],
      ],
    },
  },
  {
    delta: 150,
    psi: 90,
    directional: {
      arrive: 93,
      plan: [
        [-1, -1, -1, 21],
        [-1, -1, 0, 47],
        [1, 1, 0, 44],
      ],
    },
  },
  {
    delta: 150,
    psi: 105,
    directional: {
      arrive: 86,
      plan: [
        [1, 1, -1, 1],
        [-1, 1, 0, 59],
        [0, 1, -1, 3],
        [-1, 1, -1, 2],
        [0, -1, -1, 16],
        [1, -1, -1, 24],
      ],
    },
  },
  {
    delta: 150,
    psi: 120,
    directional: {
      arrive: 85,
      plan: [
        [-1, 1, 0, 60],
        [1, -1, -1, 20],
        [1, -1, 1, 24],
      ],
    },
  },
  {
    delta: 150,
    psi: 135,
    directional: {
      arrive: 82,
      plan: [
        [-1, 1, 0, 56],
        [-1, 1, -1, 4],
        [1, -1, 0, 44],
      ],
    },
  },
  {
    delta: 150,
    psi: 144,
    directional: {
      arrive: 83,
      plan: [
        [-1, 1, 0, 58],
        [1, -1, 0, 44],
      ],
    },
  },
  {
    delta: 150,
    psi: 150,
    directional: {
      arrive: 82,
      plan: [
        [-1, 1, 0, 57],
        [0, 1, 1, 2],
        [1, 0, 0, 1],
        [0, -1, 1, 8],
        [1, -1, -1, 36],
      ],
    },
  },
  {
    delta: 150,
    psi: 165,
    directional: {
      arrive: 83,
      plan: [
        [-1, 1, 0, 61],
        [1, -1, 1, 43],
        [0, 0, -1, 33],
      ],
    },
  },
  {
    delta: 150,
    psi: 180,
    directional: {
      arrive: 88,
      plan: [
        [-1, -1, 0, 60],
        [-1, -1, -1, 1],
        [0, 1, -1, 17],
        [1, 1, 0, 28],
      ],
    },
  },
  {
    delta: 180,
    psi: 0,
    directional: {
      arrive: 95,
      plan: [
        [-1, 0, -1, 2],
        [-1, -1, 0, 68],
        [1, 1, 0, 16],
        [1, 1, -1, 28],
      ],
    },
  },
]
