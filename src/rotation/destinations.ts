/**
 * Where to turn the car to, from level and still in the air: ways of facing
 * that come up in a game, each with why you'd want it. All to the right; to
 * the left it's the same keys mirrored (A and D, Q and E swapped).
 */
import type { Target } from "./plan"

export interface Destination {
  id: string
  name: string
  /** Why you'd turn this way, in a line. */
  why: string
  target: Target
}

const S = Math.SQRT1_2
/** Degrees off that still count as there. */
export const TOLERANCE = 6

export const DESTINATIONS: Destination[] = [
  {
    id: "up",
    name: "Nariz pra cima",
    why: "Pra subir num aerial: o nariz pro céu, o teto pra trás.",
    target: { forward: [0, 0, 1], up: [-1, 0, 0], tolerance: TOLERANCE },
  },
  {
    id: "aim-right",
    name: "Mirar à direita",
    why: "A bola está do seu lado: o nariz pra ela, o teto tanto faz.",
    target: { forward: [0, 1, 0], tolerance: TOLERANCE },
  },
  {
    id: "aim-high-right",
    name: "Mirar no alto à direita",
    why: "A bola está alta e do lado: o nariz 45° pra cima e 90° pra direita, o teto tanto faz.",
    target: { forward: [0, S, S], tolerance: TOLERANCE },
  },
  {
    id: "turn-right",
    name: "Virar à direita",
    why: "Pra cair andando pro lado: o nariz à direita e as rodas pra baixo.",
    target: { forward: [0, 1, 0], up: [0, 0, 1], tolerance: TOLERANCE },
  },
  {
    id: "back",
    name: "Meia-volta",
    why: "Pra voltar pro seu gol: o nariz pra trás e as rodas pra baixo.",
    target: { forward: [-1, 0, 0], up: [0, 0, 1], tolerance: TOLERANCE },
  },
  {
    id: "wall",
    name: "Rodas na parede",
    why: "Pra cair numa parede à direita: o mesmo rumo, com o carro deitado de lado.",
    target: { forward: [1, 0, 0], up: [0, -1, 0], tolerance: TOLERANCE },
  },
]
