/**
 * Written by `pnpm aims` (tools/rotation/aim-map.ts): the quickest keys found,
 * from level and still, to swing the nose 90° one way and hold it there, by
 * which way in the car's own frame (degrees: 0 towards the roof, 90 to the
 * right, 180 towards the floor; to the left is the mirror, yaw and roll the
 * other way). A plan is holds of [pitch, yaw, roll, ticks], then every key let
 * go; `arrive` is the tick from which the nose stays within 6°.
 */
export interface Move {
  arrive: number
  plan: [number, number, number, number][]
}

export const MOVES: [number, { plain: Move; directional: Move }][] = [
  [
    0,
    {
      plain: {
        arrive: 68,
        plan: [
          [1, 0, 0, 43],
          [-1, 0, 0, 41],
        ],
      },
      directional: {
        arrive: 61,
        plan: [
          [1, -1, 1, 16],
          [1, -1, 0, 24],
          [-1, 1, -1, 39],
        ],
      },
    },
  ],
  [
    15,
    {
      plain: {
        arrive: 73,
        plan: [
          [1, 0, 0, 40],
          [0, 1, 0, 21],
          [-1, -1, 0, 20],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [1, 1, -1, 20],
          [1, 1, 1, 22],
          [-1, -1, 0, 38],
        ],
      },
    },
  ],
  [
    30,
    {
      plain: {
        arrive: 63,
        plan: [
          [1, 1, 0, 38],
          [0, -1, 0, 15],
          [-1, -1, 0, 24],
        ],
      },
      directional: {
        arrive: 61,
        plan: [
          [1, 1, 0, 39],
          [-1, -1, -1, 38],
        ],
      },
    },
  ],
  [
    36,
    {
      plain: {
        arrive: 60,
        plan: [
          [1, 1, 0, 39],
          [-1, -1, 0, 38],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [1, 1, 0, 39],
          [-1, -1, 0, 38],
        ],
      },
    },
  ],
  [
    45,
    {
      plain: {
        arrive: 67,
        plan: [
          [1, 1, 0, 36],
          [-1, 0, 0, 32],
          [0, -1, 0, 22],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [1, 1, 0, 40],
          [-1, -1, 1, 38],
        ],
      },
    },
  ],
  [
    60,
    {
      plain: {
        arrive: 85,
        plan: [
          [0, 1, 0, 49],
          [1, -1, 0, 25],
          [-1, -1, 0, 23],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [1, 1, 1, 20],
          [1, 1, -1, 21],
          [-1, -1, 0, 38],
        ],
      },
    },
  ],
  [
    75,
    {
      plain: {
        arrive: 77,
        plan: [
          [1, 1, 0, 15],
          [0, 1, 0, 34],
          [0, -1, 0, 48],
        ],
      },
      directional: {
        arrive: 62,
        plan: [
          [1, 1, 1, 23],
          [1, 1, -1, 17],
          [-1, -1, 0, 40],
        ],
      },
    },
  ],
  [
    90,
    {
      plain: {
        arrive: 78,
        plan: [
          [0, 1, 0, 51],
          [0, -1, 0, 50],
        ],
      },
      directional: {
        arrive: 61,
        plan: [
          [-1, 1, -1, 22],
          [-1, 1, 0, 19],
          [1, -1, 1, 40],
        ],
      },
    },
  ],
  [
    105,
    {
      plain: {
        arrive: 77,
        plan: [
          [-1, 1, 0, 15],
          [0, 1, 0, 34],
          [0, -1, 0, 48],
        ],
      },
      directional: {
        arrive: 62,
        plan: [
          [-1, 1, -1, 23],
          [-1, 1, 1, 17],
          [1, -1, 0, 40],
        ],
      },
    },
  ],
  [
    120,
    {
      plain: {
        arrive: 85,
        plan: [
          [0, 1, 0, 49],
          [-1, -1, 0, 25],
          [1, -1, 0, 23],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [-1, 1, -1, 20],
          [-1, 1, 1, 21],
          [1, -1, 0, 38],
        ],
      },
    },
  ],
  [
    135,
    {
      plain: {
        arrive: 67,
        plan: [
          [-1, 1, 0, 36],
          [1, 0, 0, 32],
          [0, -1, 0, 22],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [-1, 1, 0, 40],
          [1, -1, -1, 38],
        ],
      },
    },
  ],
  [
    150,
    {
      plain: {
        arrive: 63,
        plan: [
          [-1, 1, 0, 38],
          [0, -1, 0, 15],
          [1, -1, 0, 24],
        ],
      },
      directional: {
        arrive: 61,
        plan: [
          [-1, 1, 0, 39],
          [1, -1, 1, 38],
        ],
      },
    },
  ],
  [
    165,
    {
      plain: {
        arrive: 73,
        plan: [
          [-1, 0, 0, 40],
          [0, 1, 0, 21],
          [1, -1, 0, 20],
        ],
      },
      directional: {
        arrive: 60,
        plan: [
          [-1, 1, 1, 20],
          [-1, 1, -1, 22],
          [1, -1, 0, 38],
        ],
      },
    },
  ],
  [
    180,
    {
      plain: {
        arrive: 68,
        plan: [
          [-1, 0, 0, 43],
          [1, 0, 0, 41],
        ],
      },
      directional: {
        arrive: 61,
        plan: [
          [-1, -1, -1, 16],
          [-1, -1, 0, 24],
          [1, 1, 1, 39],
        ],
      },
    },
  ],
]
