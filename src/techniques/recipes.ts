/**
 * Written by `pnpm techniques` (tools/techniques/recipes.ts): don't edit by hand.
 *
 * Each technique's keys as found by search on the page's own physics, from
 * a kickoff spot (`SPOTS`, the diagonal on the driver's right; the left one
 * is its mirror) with 33.3 boost.
 * `time` is when the car's nose reaches the ball, in ticks (120 a second).
 * Holds marked `free` are the player's own aiming at the ball after landing
 * (a tap whenever the nose is off it), played back to watch but not timed;
 * each step's `early`/`late` is how many ticks that step (and all after it)
 * can come early or late with the car still arriving on its wheels, near
 * enough straight, no more than 1 tick later; `curve` is the ticks lost
 * for each shift from -10 to +10 (99: didn't arrive properly).
 * `marks` name ticks to split the technique into parts by (the first jump,
 * the flip, the cancel, letting go of it, landing).
 */
import type { Hold } from "./keys"

export interface Step {
  tick: number
  early: number
  late: number
  curve: number[]
}

export type SpotName = "centre" | "diagonal"

export interface Recipe {
  id: string
  spot: SpotName
  time: number
  notes: Record<string, number | string | boolean>
  marks: Record<string, number>
  holds: Hold[]
  steps: Step[]
}

export const FOREVER = 100000
export const SPOTS: Record<SpotName, { x: number; y: number; yaw: number }> = {"centre":{"x":0,"y":-4608,"yaw":1.5707963267948966},"diagonal":{"x":-2048,"y":-2560,"yaw":0.7853981633974483}}
export const BOOST = 33.333333333333336

export const RECIPES: Recipe[] = [
  {
    "id": "speedflip",
    "spot": "centre",
    "time": 297.9,
    "notes": {
      "time": 297.9,
      "fair": true,
      "side": 1,
      "askew": 0.001,
      "leftGround": 62,
      "landed": 182,
      "speed": 2298,
      "boost": 0
    },
    "marks": {
      "jump": 57,
      "flip": 63,
      "cancel": 64,
      "recover": 142,
      "land": 183
    },
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 64
      },
      {
        "key": "rollLeft",
        "from": 0,
        "to": 167
      },
      {
        "key": "right",
        "from": 30,
        "to": 42
      },
      {
        "key": "jump",
        "from": 57,
        "to": 62
      },
      {
        "key": "jump",
        "from": 63,
        "to": 67
      },
      {
        "key": "back",
        "from": 64,
        "to": 142
      },
      {
        "key": "left",
        "from": 140,
        "to": 166
      },
      {
        "key": "forward",
        "from": 142,
        "to": 100142
      },
      {
        "key": "left",
        "from": 188,
        "to": 191,
        "free": true
      },
      {
        "key": "right",
        "from": 196,
        "to": 200,
        "free": true
      },
      {
        "key": "left",
        "from": 206,
        "to": 209,
        "free": true
      },
      {
        "key": "right",
        "from": 219,
        "to": 222,
        "free": true
      },
      {
        "key": "left",
        "from": 228,
        "to": 231,
        "free": true
      },
      {
        "key": "right",
        "from": 241,
        "to": 244,
        "free": true
      },
      {
        "key": "left",
        "from": 250,
        "to": 253,
        "free": true
      },
      {
        "key": "right",
        "from": 263,
        "to": 266,
        "free": true
      },
      {
        "key": "left",
        "from": 272,
        "to": 275,
        "free": true
      },
      {
        "key": "right",
        "from": 284,
        "to": 287,
        "free": true
      },
      {
        "key": "left",
        "from": 293,
        "to": 297,
        "free": true
      }
    ],
    "steps": [
      {
        "tick": 30,
        "early": 10,
        "late": 10,
        "curve": [
          0.72,
          0.61,
          0.47,
          0.36,
          0.27,
          0.19,
          0.11,
          0.05,
          0.04,
          0.03,
          0,
          0,
          -0.02,
          -0.06,
          -0.04,
          -0.02,
          -0.02,
          0,
          0.04,
          0.07,
          0.1
        ]
      },
      {
        "tick": 42,
        "early": 3,
        "late": 3,
        "curve": [
          10.32,
          8.79,
          7.41,
          6.02,
          4.76,
          2.65,
          1.95,
          0.6,
          0.29,
          0.09,
          0,
          0.05,
          0.27,
          0.71,
          1.42,
          3.03,
          5.54,
          7.07,
          8.8,
          10.79,
          13.09
        ]
      },
      {
        "tick": 57,
        "early": 10,
        "late": 10,
        "curve": [
          0.54,
          0.44,
          0.28,
          0.23,
          0.15,
          0.09,
          0.02,
          -0.02,
          -0.01,
          0.01,
          0,
          0.03,
          0.01,
          0.05,
          0.06,
          0.1,
          0.14,
          0.17,
          0.25,
          0.29,
          0.36
        ]
      },
      {
        "tick": 62,
        "early": 1,
        "late": 6,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.03,
          0,
          0.09,
          0.23,
          0.45,
          0.63,
          0.79,
          1,
          1.2,
          1.44,
          1.87,
          2.21
        ]
      },
      {
        "tick": 63,
        "early": 0,
        "late": 6,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0,
          0.13,
          0.24,
          0.38,
          0.54,
          0.7,
          0.88,
          1.1,
          1.27,
          1.43,
          1.62
        ]
      },
      {
        "tick": 64,
        "early": 0,
        "late": 2,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0,
          0.4,
          0.81,
          1.05,
          1.32,
          1.61,
          1.95,
          2.24,
          2.85,
          3.45,
          3.8
        ]
      },
      {
        "tick": 67,
        "early": 3,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.52,
          0.1,
          -0.04,
          0,
          0,
          0.04,
          0.03,
          0.04,
          0.04,
          0.06,
          0.05,
          0.08,
          0.1,
          0.11
        ]
      },
      {
        "tick": 140,
        "early": 3,
        "late": 10,
        "curve": [
          9.23,
          7.38,
          8.35,
          8.53,
          6.01,
          2.1,
          1.26,
          0.52,
          0.1,
          -0.04,
          0,
          0,
          0.04,
          0.03,
          0.04,
          0.04,
          0.06,
          0.05,
          0.08,
          0.1,
          0.11
        ]
      },
      {
        "tick": 142,
        "early": 3,
        "late": 10,
        "curve": [
          9.34,
          7.54,
          8.58,
          8.75,
          6.13,
          5.74,
          1.72,
          0.55,
          0.14,
          -0.06,
          0,
          0.01,
          0.02,
          0.03,
          0.03,
          0.05,
          0.05,
          0.06,
          0.06,
          0.07,
          0.08
        ]
      },
      {
        "tick": 166,
        "early": 10,
        "late": 10,
        "curve": [
          0.03,
          0.04,
          0.01,
          0.04,
          0.02,
          0.01,
          0.04,
          -0.02,
          0.03,
          0.01,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      },
      {
        "tick": 167,
        "early": 10,
        "late": 10,
        "curve": [
          0.01,
          0.01,
          -0.01,
          0.01,
          0,
          -0.01,
          0.02,
          0.01,
          0.01,
          0.02,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0
        ]
      }
    ]
  },
  {
    "id": "front-cancel",
    "spot": "centre",
    "time": 293.39,
    "notes": {
      "time": 293.39,
      "fair": true,
      "side": 1,
      "askew": 0.004,
      "leftGround": 58,
      "landed": 171,
      "speed": 2300,
      "boost": 0
    },
    "marks": {
      "jump": 53,
      "flip": 59,
      "cancel": 60,
      "recover": 137,
      "land": 172
    },
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 60
      },
      {
        "key": "jump",
        "from": 53,
        "to": 56
      },
      {
        "key": "jump",
        "from": 59,
        "to": 63
      },
      {
        "key": "back",
        "from": 60,
        "to": 137
      },
      {
        "key": "forward",
        "from": 137,
        "to": 100137
      }
    ],
    "steps": [
      {
        "tick": 53,
        "early": 10,
        "late": 10,
        "curve": [
          0.24,
          0.17,
          0.12,
          0.07,
          0.04,
          0.01,
          -0.01,
          -0.02,
          -0.02,
          -0.01,
          0,
          0.02,
          0.05,
          0.08,
          0.12,
          0.17,
          0.22,
          0.28,
          0.35,
          0.42,
          0.5
        ]
      },
      {
        "tick": 56,
        "early": 1,
        "late": 4,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          -0.2,
          0,
          0.21,
          0.42,
          0.64,
          0.86,
          1.1,
          1.34,
          1.67,
          1.97,
          2.28,
          2.65
        ]
      },
      {
        "tick": 59,
        "early": 1,
        "late": 4,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          -0.2,
          0,
          0.2,
          0.41,
          0.63,
          0.85,
          1.08,
          1.32,
          1.57,
          1.82,
          2.17,
          2.45
        ]
      },
      {
        "tick": 60,
        "early": 0,
        "late": 0,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0,
          1.26,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99
        ]
      },
      {
        "tick": 63,
        "early": 3,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.3,
          0.22,
          0.01,
          0,
          0,
          0.01,
          0.02,
          0.02,
          0.03,
          0.04,
          0.04,
          0.05,
          0.05,
          0.06
        ]
      },
      {
        "tick": 137,
        "early": 6,
        "late": 10,
        "curve": [
          9.35,
          2.57,
          2.22,
          1.01,
          0.49,
          0.34,
          0.59,
          0.3,
          0.22,
          0.01,
          0,
          0,
          0.01,
          0.02,
          0.02,
          0.03,
          0.04,
          0.04,
          0.05,
          0.05,
          0.06
        ]
      }
    ]
  },
  {
    "id": "front-flip",
    "spot": "centre",
    "time": 303.3,
    "notes": {
      "time": 303.3,
      "fair": true,
      "side": 0,
      "askew": 0.001,
      "leftGround": 110,
      "landed": 281,
      "speed": 2300,
      "boost": 3
    },
    "marks": {
      "land": 282
    },
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 146
      },
      {
        "key": "forward",
        "from": 0,
        "to": 100000
      },
      {
        "key": "jump",
        "from": 105,
        "to": 118
      },
      {
        "key": "jump",
        "from": 119,
        "to": 123
      },
      {
        "key": "boost",
        "from": 211,
        "to": 100211
      }
    ],
    "steps": [
      {
        "tick": 105,
        "early": 10,
        "late": 5,
        "curve": [
          0.49,
          0.44,
          0.39,
          0.34,
          0.29,
          0.24,
          0.19,
          0.14,
          0.09,
          0.05,
          0,
          -0.02,
          0.19,
          0.4,
          0.63,
          0.86,
          1.09,
          1.32,
          1.55,
          1.79,
          2.02
        ]
      },
      {
        "tick": 118,
        "early": 1,
        "late": 2,
        "curve": [
          99,
          99,
          99,
          99,
          4.18,
          99,
          99,
          99,
          99,
          0.05,
          0,
          -0.01,
          0.24,
          99,
          0.7,
          0.98,
          1.2,
          1.52,
          1.8,
          99,
          99
        ]
      },
      {
        "tick": 119,
        "early": 0,
        "late": 5,
        "curve": [
          51.11,
          49.49,
          47.95,
          46.6,
          45,
          43.37,
          41.87,
          40.23,
          38.84,
          38.46,
          0,
          -0.03,
          0.19,
          0.4,
          0.62,
          0.85,
          99,
          1.31,
          1.54,
          1.8,
          99
        ]
      },
      {
        "tick": 123,
        "early": 2,
        "late": 10,
        "curve": [
          51.11,
          49.49,
          47.95,
          46.6,
          45,
          43.37,
          43.11,
          99,
          0.11,
          0.03,
          0,
          0.01,
          0.04,
          0.09,
          0.16,
          0.24,
          0.34,
          0.46,
          0.59,
          0.74,
          0.91
        ]
      },
      {
        "tick": 146,
        "early": 2,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          0.47,
          0.33,
          99,
          99,
          0.11,
          0.03,
          0,
          0.01,
          0.04,
          0.09,
          0.16,
          0.24,
          0.34,
          0.46,
          0.59,
          0.74,
          0.91
        ]
      },
      {
        "tick": 211,
        "early": 2,
        "late": 10,
        "curve": [
          99,
          99,
          0.27,
          0.19,
          0.15,
          0.09,
          0.1,
          99,
          0.08,
          0.03,
          0,
          0.01,
          0.02,
          0.03,
          0.04,
          0.05,
          0.06,
          0.08,
          0.09,
          0.1,
          0.11
        ]
      }
    ]
  },
  {
    "id": "boost",
    "spot": "centre",
    "time": 314.89,
    "notes": {
      "time": 314.89,
      "fair": true,
      "side": 0,
      "askew": 0,
      "leftGround": -1,
      "landed": -1,
      "speed": 2300,
      "boost": 0
    },
    "marks": {},
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 100000
      }
    ],
    "steps": []
  },
  {
    "id": "speedflip",
    "spot": "diagonal",
    "time": 229.07,
    "notes": {
      "time": 229.07,
      "fair": true,
      "side": 0,
      "askew": 0.008,
      "leftGround": 63,
      "landed": 181,
      "speed": 2283,
      "boost": 0
    },
    "marks": {
      "jump": 58,
      "flip": 64,
      "cancel": 65,
      "recover": 143,
      "land": 182
    },
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 65
      },
      {
        "key": "right",
        "from": 0,
        "to": 25
      },
      {
        "key": "rollLeft",
        "from": 0,
        "to": 159
      },
      {
        "key": "jump",
        "from": 58,
        "to": 63
      },
      {
        "key": "jump",
        "from": 64,
        "to": 68
      },
      {
        "key": "back",
        "from": 65,
        "to": 143
      },
      {
        "key": "right",
        "from": 90,
        "to": 150
      },
      {
        "key": "left",
        "from": 138,
        "to": 164
      },
      {
        "key": "forward",
        "from": 143,
        "to": 100143
      },
      {
        "key": "left",
        "from": 187,
        "to": 190,
        "free": true
      },
      {
        "key": "right",
        "from": 195,
        "to": 199,
        "free": true
      },
      {
        "key": "left",
        "from": 204,
        "to": 208,
        "free": true
      },
      {
        "key": "right",
        "from": 213,
        "to": 217,
        "free": true
      },
      {
        "key": "left",
        "from": 223,
        "to": 227,
        "free": true
      }
    ],
    "steps": [
      {
        "tick": 25,
        "early": 2,
        "late": 2,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          2.29,
          1.33,
          0.63,
          0.21,
          0,
          0.2,
          0.74,
          1.77,
          99,
          99,
          99,
          99,
          99,
          99,
          99
        ]
      },
      {
        "tick": 58,
        "early": 10,
        "late": 10,
        "curve": [
          0.67,
          0.46,
          0.24,
          0.17,
          0.08,
          0.03,
          -0.01,
          -0.03,
          -0.04,
          -0.01,
          0,
          0.01,
          0.02,
          0.04,
          0.07,
          0.1,
          0.14,
          0.19,
          0.25,
          0.3,
          0.38
        ]
      },
      {
        "tick": 63,
        "early": 1,
        "late": 5,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.01,
          0,
          0.15,
          0.27,
          0.45,
          0.65,
          0.85,
          1.04,
          1.23,
          1.41,
          1.58,
          1.75
        ]
      },
      {
        "tick": 64,
        "early": 0,
        "late": 6,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0,
          0.16,
          0.27,
          0.47,
          0.64,
          0.79,
          0.99,
          1.2,
          1.39,
          1.6,
          1.79
        ]
      },
      {
        "tick": 65,
        "early": 0,
        "late": 3,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          168.42,
          169.44,
          0,
          0.18,
          0.62,
          0.87,
          1.38,
          2.04,
          2.6,
          3.29,
          4.21,
          5.22,
          6.2
        ]
      },
      {
        "tick": 68,
        "early": 1,
        "late": 8,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.38,
          0,
          0,
          0.04,
          0.06,
          0.11,
          0.17,
          0.28,
          0.43,
          0.78,
          1.44,
          2.09
        ]
      },
      {
        "tick": 90,
        "early": 1,
        "late": 8,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.38,
          0,
          0,
          0.04,
          0.06,
          0.11,
          0.17,
          0.28,
          0.43,
          0.78,
          1.44,
          2.09
        ]
      },
      {
        "tick": 138,
        "early": 1,
        "late": 9,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.39,
          0,
          0.01,
          0.04,
          0.06,
          0.09,
          0.15,
          0.19,
          0.32,
          0.44,
          0.76,
          1.15
        ]
      },
      {
        "tick": 143,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.39,
          0,
          0,
          0.05,
          0.05,
          0.05,
          0.07,
          0.1,
          0.14,
          0.15,
          0.2,
          0.22
        ]
      },
      {
        "tick": 150,
        "early": 10,
        "late": 10,
        "curve": [
          0.29,
          0.23,
          0.15,
          0.1,
          0.04,
          0,
          0,
          0,
          0.01,
          0.01,
          0,
          -0.01,
          0.03,
          0.02,
          0.02,
          0.03,
          0.05,
          0.07,
          0.09,
          0.13,
          0.14
        ]
      },
      {
        "tick": 159,
        "early": 10,
        "late": 10,
        "curve": [
          0.21,
          0.14,
          0.07,
          0.04,
          0.04,
          0.01,
          0.01,
          0.02,
          0.01,
          0.03,
          0,
          -0.05,
          -0.04,
          -0.04,
          -0.03,
          -0.01,
          0.05,
          0.01,
          0.01,
          -0.03,
          -0.03
        ]
      },
      {
        "tick": 164,
        "early": 10,
        "late": 10,
        "curve": [
          0.3,
          0.25,
          0.2,
          0.15,
          0.12,
          0.09,
          0.07,
          0.05,
          0.04,
          0,
          0,
          -0.07,
          -0.06,
          -0.07,
          -0.04,
          0.02,
          0.02,
          0.02,
          0.02,
          0.02,
          0.02
        ]
      }
    ]
  },
  {
    "id": "speedflip-right",
    "spot": "diagonal",
    "time": 228.9,
    "notes": {
      "time": 228.9,
      "fair": true,
      "side": 4,
      "askew": 0.011,
      "leftGround": 63,
      "landed": 183,
      "speed": 2279,
      "boost": 0
    },
    "marks": {
      "jump": 58,
      "flip": 64,
      "cancel": 65,
      "recover": 142,
      "land": 184
    },
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 65
      },
      {
        "key": "rollRight",
        "from": 0,
        "to": 159
      },
      {
        "key": "left",
        "from": 30,
        "to": 36
      },
      {
        "key": "jump",
        "from": 58,
        "to": 63
      },
      {
        "key": "jump",
        "from": 64,
        "to": 68
      },
      {
        "key": "back",
        "from": 65,
        "to": 142
      },
      {
        "key": "left",
        "from": 92,
        "to": 114
      },
      {
        "key": "right",
        "from": 119,
        "to": 148
      },
      {
        "key": "forward",
        "from": 142,
        "to": 100142
      },
      {
        "key": "right",
        "from": 189,
        "to": 193,
        "free": true
      },
      {
        "key": "left",
        "from": 197,
        "to": 202,
        "free": true
      },
      {
        "key": "right",
        "from": 206,
        "to": 211,
        "free": true
      },
      {
        "key": "left",
        "from": 215,
        "to": 220,
        "free": true
      },
      {
        "key": "right",
        "from": 224,
        "to": 229,
        "free": true
      }
    ],
    "steps": [
      {
        "tick": 30,
        "early": 9,
        "late": 10,
        "curve": [
          1.04,
          0.78,
          0.57,
          0.45,
          0.35,
          0.17,
          0.1,
          0.06,
          0.03,
          -0.02,
          0,
          -0.02,
          -0.04,
          -0.04,
          -0.04,
          -0.02,
          0,
          0.02,
          0.05,
          0.09,
          0.13
        ]
      },
      {
        "tick": 36,
        "early": 2,
        "late": 2,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          2.48,
          1.51,
          0.77,
          0.28,
          0,
          0.13,
          0.68,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99
        ]
      },
      {
        "tick": 58,
        "early": 10,
        "late": 10,
        "curve": [
          0.76,
          0.54,
          0.38,
          0.24,
          0.11,
          0.05,
          0.05,
          0.02,
          -0.01,
          -0.01,
          0,
          -0.02,
          0,
          0,
          0.03,
          0.05,
          0.09,
          0.12,
          0.17,
          0.22,
          0.28
        ]
      },
      {
        "tick": 63,
        "early": 1,
        "late": 6,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.03,
          0,
          0.05,
          0.21,
          0.39,
          0.58,
          0.73,
          0.87,
          1.01,
          1.13,
          1.27,
          1.39
        ]
      },
      {
        "tick": 64,
        "early": 0,
        "late": 6,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0,
          0.08,
          0.21,
          0.35,
          0.5,
          0.67,
          0.84,
          1.05,
          1.22,
          1.4,
          1.57
        ]
      },
      {
        "tick": 65,
        "early": 0,
        "late": 3,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          173.02,
          173.38,
          177.58,
          0,
          0.33,
          0.72,
          0.94,
          1.39,
          1.88,
          2.36,
          2.91,
          3.9,
          4.9,
          5.74
        ]
      },
      {
        "tick": 68,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.19,
          0,
          0.12,
          0.1,
          0.08,
          0.08,
          0.1,
          0.12,
          0.12,
          0.09,
          0.1,
          0.1
        ]
      },
      {
        "tick": 92,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.19,
          0,
          0.12,
          0.1,
          0.08,
          0.08,
          0.1,
          0.12,
          0.12,
          0.09,
          0.1,
          0.1
        ]
      },
      {
        "tick": 114,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.15,
          0,
          0.12,
          0.09,
          0.08,
          0.08,
          0.08,
          0.05,
          0.09,
          0.06,
          0.06,
          0.02
        ]
      },
      {
        "tick": 119,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.17,
          0,
          0.13,
          0.11,
          0.09,
          0.09,
          0.1,
          0.07,
          0.1,
          0.1,
          0.07,
          0.09
        ]
      },
      {
        "tick": 142,
        "early": 1,
        "late": 10,
        "curve": [
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          99,
          0.17,
          0,
          0.13,
          0.11,
          0.11,
          0.12,
          0.12,
          0.09,
          0.08,
          0.12,
          0.12,
          0.13
        ]
      },
      {
        "tick": 148,
        "early": 10,
        "late": 10,
        "curve": [
          -0.19,
          -0.16,
          -0.14,
          -0.12,
          -0.1,
          -0.09,
          -0.1,
          -0.06,
          -0.03,
          -0.01,
          0,
          -0.01,
          0,
          0,
          0,
          0.01,
          -0.01,
          -0.01,
          0,
          0.01,
          -0.01
        ]
      },
      {
        "tick": 159,
        "early": 10,
        "late": 10,
        "curve": [
          -0.09,
          -0.08,
          -0.08,
          -0.07,
          -0.06,
          -0.09,
          -0.11,
          -0.06,
          -0.08,
          -0.03,
          0,
          -0.01,
          -0.02,
          0.02,
          0.03,
          -0.01,
          0.03,
          0.02,
          0.05,
          0.01,
          0.02
        ]
      }
    ]
  },
  {
    "id": "boost",
    "spot": "diagonal",
    "time": 266.47,
    "notes": {
      "time": 266.47,
      "fair": true,
      "side": 0,
      "askew": 0.01,
      "leftGround": -1,
      "landed": -1,
      "speed": 1865,
      "boost": 0
    },
    "marks": {},
    "holds": [
      {
        "key": "boost",
        "from": 0,
        "to": 100000
      },
      {
        "key": "forward",
        "from": 0,
        "to": 100000
      },
      {
        "key": "right",
        "from": 6,
        "to": 20,
        "free": true
      },
      {
        "key": "left",
        "from": 22,
        "to": 32,
        "free": true
      },
      {
        "key": "right",
        "from": 34,
        "to": 42,
        "free": true
      },
      {
        "key": "left",
        "from": 44,
        "to": 51,
        "free": true
      },
      {
        "key": "right",
        "from": 53,
        "to": 59,
        "free": true
      },
      {
        "key": "left",
        "from": 62,
        "to": 67,
        "free": true
      },
      {
        "key": "right",
        "from": 71,
        "to": 76,
        "free": true
      },
      {
        "key": "left",
        "from": 79,
        "to": 85,
        "free": true
      },
      {
        "key": "right",
        "from": 87,
        "to": 93,
        "free": true
      },
      {
        "key": "left",
        "from": 96,
        "to": 101,
        "free": true
      },
      {
        "key": "right",
        "from": 105,
        "to": 109,
        "free": true
      },
      {
        "key": "left",
        "from": 115,
        "to": 119,
        "free": true
      },
      {
        "key": "right",
        "from": 123,
        "to": 127,
        "free": true
      },
      {
        "key": "left",
        "from": 133,
        "to": 137,
        "free": true
      },
      {
        "key": "right",
        "from": 141,
        "to": 145,
        "free": true
      },
      {
        "key": "left",
        "from": 151,
        "to": 154,
        "free": true
      },
      {
        "key": "right",
        "from": 163,
        "to": 166,
        "free": true
      },
      {
        "key": "left",
        "from": 172,
        "to": 175,
        "free": true
      },
      {
        "key": "right",
        "from": 184,
        "to": 187,
        "free": true
      },
      {
        "key": "left",
        "from": 193,
        "to": 196,
        "free": true
      },
      {
        "key": "right",
        "from": 205,
        "to": 208,
        "free": true
      },
      {
        "key": "left",
        "from": 214,
        "to": 217,
        "free": true
      },
      {
        "key": "right",
        "from": 226,
        "to": 229,
        "free": true
      },
      {
        "key": "left",
        "from": 235,
        "to": 239,
        "free": true
      },
      {
        "key": "right",
        "from": 243,
        "to": 247,
        "free": true
      },
      {
        "key": "left",
        "from": 253,
        "to": 256,
        "free": true
      },
      {
        "key": "right",
        "from": 264,
        "to": 267,
        "free": true
      }
    ],
    "steps": []
  }
]
