/**
 * The techniques to practise, in the page's words, and how a recipe's holds
 * read as steps: what to press or let go of, and when.
 */
import { mirror, type Hold, type Key } from "./keys"
import { FOREVER, RECIPES, SPOTS, type Recipe, type SpotName, type Step } from "./recipes"

export const TICK_MS = 1000 / 120

/** Where the kickoff starts: the back centre, or a diagonal (left or right, as the driver sees it). */
export type Kickoff = "centre" | "diagonal-left" | "diagonal-right"

export const KICKOFFS: { id: Kickoff; name: string }[] = [
  { id: "centre", name: "Meio" },
  { id: "diagonal-left", name: "Diagonal esq." },
  { id: "diagonal-right", name: "Diagonal dir." },
]

/** The ticks a recipe's parts start and end on, from its marks. */
type Marks = Record<string, number>

/**
 * A part of a technique to practise on its own: the keys that are yours from
 * `from` up to `to`; the page plays every other key, and yours outside that,
 * as the recipe does. Only your moments are timed.
 */
export interface Stage {
  name: string
  /** What to do, with `{angle}` and `{roll}` standing for the side key tapped before the jump and the air roll flipped with. */
  hint: string
  keys: Key[] | "all"
  from(marks: Marks): number
  to(marks: Marks): number
}

const ALL: Stage = { name: "Tudo junto", hint: "A técnica inteira, do começo ao fim.", keys: "all", from: () => 0, to: () => FOREVER }

export interface Technique {
  id: string
  name: string
  /** One line on what it is. */
  summary: string
  /** It goes to either side (the recipe's is to the left). */
  sides: boolean
  /** The recipe to the right off the centre, when it isn't the left one mirrored. */
  rightId?: string
  /** Only there for its time to the ball, not to practise. */
  reference?: boolean
  /** The parts to practise, the whole thing last. */
  stages: Stage[]
}

export const TECHNIQUES: Technique[] = [
  {
    id: "speedflip",
    name: "Speedflip",
    summary: "Flip na diagonal cancelado: o carro gira de lado com o nariz pra frente e o boost empurra o tempo todo. No teclado, a diagonal vem do air roll direcional, não da seta pro lado.",
    sides: true,
    rightId: "speedflip-right",
    stages: [
      {
        name: "Ângulo e pulo",
        hint: "Toque {angle} rapidinho e pule. O resto a página faz.",
        keys: ["left", "right", "jump"],
        from: () => 0,
        to: (m) => m.jump + 1,
      },
      {
        name: "+ flip e cancel",
        hint: "Agora segure também acelerar e {roll} desde o começo. Pule de novo só com acelerar (o air roll já deixa o flip na diagonal) e, no tick seguinte, troque acelerar por ré.",
        keys: ["left", "right", "jump", "forward", "back", "rollLeft", "rollRight"],
        from: () => 0,
        to: (m) => m.cancel + 1,
      },
      {
        name: "+ giro e queda",
        hint: "Tudo, com boost: segure ré e {roll} enquanto o carro gira, acerte a direção no ar e volte pro acelerar pra cair andando.",
        keys: "all",
        from: () => 0,
        to: () => FOREVER,
      },
    ],
  },
  {
    id: "front-cancel",
    name: "Front flip cancelado",
    summary: "O mesmo cancel num flip reto.",
    sides: false,
    reference: true,
    stages: [ALL],
  },
  {
    id: "front-flip",
    name: "Front flip",
    summary: "Um front flip comum, soltando o boost enquanto o carro capota. Para comparar.",
    sides: false,
    reference: true,
    stages: [ALL],
  },
  {
    id: "boost",
    name: "Só boost",
    summary: "Boost e acelerar até a bola, sem pular. Para comparar.",
    sides: false,
    reference: true,
    stages: [ALL],
  },
]

const find = (id: string, spot: SpotName): Recipe | undefined => RECIPES.find((recipe) => recipe.id === id && recipe.spot === spot)

/** The recipes there are for a technique off this kickoff (one per side, or the one). */
export function available(technique: Technique, kickoff: Kickoff) {
  return Boolean(find(technique.id, kickoff === "centre" ? "centre" : "diagonal"))
}

/** A recipe as played: its holds turned to the side and spot picked, and where the car starts. */
export interface Played {
  recipe: Recipe
  holds: Hold[]
  spot: { x: number; y: number; yaw: number }
}

/**
 * The recipe for a technique, kickoff and side. Off the centre, the right is the left mirrored. The diagonals
 * were searched on the driver's right; the left one is that mirrored, so its flips swap sides too.
 */
export function played(technique: Technique, kickoff: Kickoff, right: boolean): Played | undefined {
  right = technique.sides && right
  if (kickoff === "centre") {
    const recipe = find(technique.id, "centre")
    return recipe && { recipe, holds: right ? mirror(recipe.holds) : recipe.holds, spot: SPOTS.centre }
  }
  const world = kickoff === "diagonal-left"
  // On the left diagonal, a flip to the right is the right diagonal's flip to the left, mirrored.
  const searchedRight = technique.sides && right !== world
  const recipe = (searchedRight && technique.rightId ? find(technique.rightId, "diagonal") : undefined) ?? find(technique.id, "diagonal")
  if (!recipe) return undefined
  const spot = SPOTS.diagonal
  return { recipe, holds: world ? mirror(recipe.holds) : recipe.holds, spot: world ? { x: -spot.x, y: spot.y, yaw: Math.PI - spot.yaw } : spot }
}

/** A stage's span and keys for a recipe. */
export interface Span {
  keys: Set<Key> | "all"
  from: number
  to: number
}

export const spanOf = (stage: Stage, recipe: Recipe): Span => ({
  keys: stage.keys === "all" ? "all" : new Set(stage.keys),
  from: Math.max(0, stage.from(recipe.marks)),
  to: stage.to(recipe.marks),
})

export const owns = (span: Span, key: Key, tick: number) => (span.keys === "all" || span.keys.has(key)) && tick >= span.from && tick < span.to

/** The side keys in a recipe: the one tapped before the jump to angle the car, and the air roll flipped with. */
export function sideKeys(recipe: Recipe, holds: Hold[]): { angle?: Key; roll?: Key } {
  const side = (hold: Hold) => (hold.key === "left" || hold.key === "right") && !hold.free
  const flipTick = recipe.marks.flip
  const roll = flipTick === undefined ? undefined : holds.find((hold) => (hold.key === "rollLeft" || hold.key === "rollRight") && hold.from <= flipTick && hold.to > flipTick)?.key
  const angle = recipe.marks.jump === undefined ? undefined : holds.find((hold) => side(hold) && hold.from < recipe.marks.jump)?.key
  return { angle, roll }
}

/** What each key is called on the page. */
export const KEY_NAMES: Record<Key, string> = {
  boost: "Boost",
  forward: "Acelerar",
  back: "Ré",
  left: "Esquerda",
  right: "Direita",
  jump: "Pular",
  rollLeft: "Air roll esq.",
  rollRight: "Air roll dir.",
  powerslide: "Powerslide",
}

/** A key going down or coming up. */
export interface Change {
  tick: number
  key: Key
  down: boolean
}

export function changesOf(holds: Hold[]): Change[] {
  const changes: Change[] = []
  for (const hold of holds) {
    changes.push({ tick: hold.from, key: hold.key, down: true })
    if (hold.to < FOREVER) changes.push({ tick: hold.to, key: hold.key, down: false })
  }
  return changes.sort((a, b) => a.tick - b.tick || Number(b.down) - Number(a.down))
}

/** The recipe's moments: the start, then every tick something changes, with its timing window. */
export interface Moment {
  tick: number
  changes: Change[]
  step?: Step
}

export function momentsOf(recipe: Recipe, holds: Hold[]): Moment[] {
  const byTick = new Map<number, Change[]>()
  for (const change of changesOf(holds.filter((hold) => !hold.free))) byTick.set(change.tick, [...(byTick.get(change.tick) ?? []), change])
  return [...byTick].map(([tick, changes]) => ({ tick, changes, step: recipe.steps.find((step) => step.tick === tick) }))
}

/** The moments that are yours in a stage, with only your keys' changes. */
export function momentsIn(moments: Moment[], span: Span): Moment[] {
  return moments
    .map((moment) => ({ ...moment, changes: moment.changes.filter((change) => owns(span, change.key, moment.tick)) }))
    .filter((moment) => moment.changes.length > 0)
}

/** The ticks worth drawing for a stage: its own and a little either side; all of it up to landing for the whole thing. */
export function viewOf(recipe: Recipe, span: Span): [number, number] {
  const land = recipe.marks.land ?? Math.ceil(recipe.time)
  const last = Math.min(span.to, land + 18, Math.ceil(recipe.time))
  if (span.from === 0 && span.to >= FOREVER) return [0, Math.max(last, 60)]
  return [Math.max(0, span.from - 12), last + 12]
}

/** The keys a recipe uses, in a steady order. */
export function keysOf(holds: Hold[]): Key[] {
  const order: Key[] = ["boost", "forward", "back", "left", "right", "jump", "rollLeft", "rollRight", "powerslide"]
  const used = new Set(holds.map((hold) => hold.key))
  return order.filter((key) => used.has(key))
}

/** Per-tick sets of keys as holds. */
export function holdsFromTicks(ticks: Set<Key>[]): Hold[] {
  const holds: Hold[] = []
  const open = new Map<Key, number>()
  ticks.forEach((down, tick) => {
    for (const [key, from] of open) {
      if (!down.has(key)) {
        holds.push({ key, from, to: tick })
        open.delete(key)
      }
    }
    for (const key of down) if (!open.has(key)) open.set(key, tick)
  })
  for (const [key, from] of open) holds.push({ key, from, to: ticks.length })
  return holds.sort((a, b) => a.from - b.from)
}

/** How one of the recipe's moments went in a try. */
export interface Graded {
  moment: Moment
  /** When the try did it (the mean of its changes that were found), or undefined if missed. */
  tick?: number
  /** Ticks early (negative) or late against the recipe, counted from the previous moment, as the windows are. */
  off?: number
  inWindow?: boolean
  /** Changes the try never made. */
  missing: Change[]
}

/**
 * Matches each of the recipe's changes with the try's nearest same change
 * (the same key, the same way, within half a second, each used once) and
 * says, moment by moment, how early or late it came after the one before.
 */
export function grade(moments: Moment[], mine: Hold[]): Graded[] {
  const pool = changesOf(mine)
  const used = new Set<Change>()
  let previous = { ideal: 0, mine: 0 }
  return moments.map((moment) => {
    const found: number[] = []
    const missing: Change[] = []
    for (const change of moment.changes) {
      let best: Change | undefined
      for (const candidate of pool) {
        if (used.has(candidate) || candidate.key !== change.key || candidate.down !== change.down) continue
        if (Math.abs(candidate.tick - change.tick) > 60) continue
        if (!best || Math.abs(candidate.tick - change.tick) < Math.abs(best.tick - change.tick)) best = candidate
      }
      if (best) {
        used.add(best)
        found.push(best.tick)
      } else missing.push(change)
    }
    if (!found.length) return { moment, missing }
    const tick = found.reduce((sum, t) => sum + t, 0) / found.length
    const off = tick - previous.mine - (moment.tick - previous.ideal)
    previous = { ideal: moment.tick, mine: tick }
    const step = moment.step
    const inWindow = step ? off >= -step.early && off <= step.late : Math.abs(off) <= 1
    return { moment, tick, off, inWindow: inWindow && !missing.length, missing }
  })
}

export const ms = (ticks: number) => Math.round(ticks * TICK_MS)
export const seconds = (ticks: number) => (ticks / 120).toFixed(2).replace(".", ",")

/** How far a moment of a try was out of its window, in ticks (0 if in it); a missed one counts as far out. */
export function outBy(g: Graded): number {
  if (g.off === undefined || g.missing.length) return 99
  if (g.inWindow) return 0
  const step = g.moment.step
  const early = step?.early ?? 1
  const late = step?.late ?? 1
  return g.off < 0 ? -g.off - early : g.off - late
}

/** The try's moments out of their windows, the worst first. */
export const mistakes = (graded: Graded[]) => graded.filter((g) => outBy(g) > 0).sort((a, b) => outBy(b) - outBy(a))
