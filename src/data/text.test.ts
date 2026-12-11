/**
 * The text says what the data does. A blurb or an upgrade note that names a number ("Sees 7 cells", "six
 * bugs", "take double") is a promise to the player, and a retune that moves the number without the text
 * turns it into a lie that no other test notices. So every number written in the text of a plant, an
 * insect or a bonus must be stated by a claim below, and each claim reads the number it states from the
 * data: a blurb from tier 1 (the plant as planted), a note from the tier it reaches. No test here names a
 * shipping number; when one fails, the fix is the text in src/data (or a new claim), never a number here.
 */
import { describe, expect, it } from 'vitest'
import type { BonusEffect, InsectAbility, InsectDef, PlantAttack, RulesDef } from '../sim/types.ts'
import { BONUSES } from './bonuses.ts'
import { INSECTS } from './insects.ts'
import { PLANTS } from './plants.ts'
import { RULES } from './rules.ts'

/**
 * How the text writes a number. "halves" is "speed x 0.5"; "double" and "triple" are multipliers; "a
 * third of" is a share. A number word missing here is not seen at all: add it before the text uses it.
 */
const WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  half: 0.5,
  halves: 0.5,
  double: 2,
  twice: 2,
  triple: 3,
  thrice: 3,
  third: 1 / 3,
  quarter: 0.25,
}

/** Every way a number can stand in the text: a word of WORDS or digits. */
const NUMBER = new RegExp(`\\b(?:\\d+(?:\\.\\d+)?|${Object.keys(WORDS).join('|')})\\b`, 'gi')

const numberOf = (written: string): number | undefined => {
  const word = WORDS[written.toLowerCase()]
  if (word !== undefined) return word
  return /^\d+(?:\.\d+)?$/.test(written) ? Number(written) : undefined
}

/** How many bugs one blow of the attack strikes; a shot without a splash strikes the one it aims at. */
const heads = (a: PlantAttack): number | undefined => {
  if (a.kind === 'line') return a.maxTargets
  if (a.kind === 'ring' || a.kind === 'burr') return a.targets
  if (a.kind === 'shot') return a.splash === undefined ? 1 : a.maxTargets
  return undefined
}

/** How far the attack sees, in cells. */
const reach = (a: PlantAttack): number | undefined => {
  if (a.kind === 'shot') return a.maxRange
  if (a.kind === 'line') return a.range
  return undefined
}

/** A phrase that states a number (its first group) and where the data keeps that number. */
interface Claim<Of> {
  phrase: RegExp
  says: string
  value: (of: Of, rules: RulesDef) => number | undefined
}

/**
 * The phrase `before` + a number + `after`. The number may be a word or digits with a decimal part, so
 * that a note set right after a retune ("Sees 7.5 cells") is read, not reported as unclaimed.
 */
const said = (before: string, after: string): RegExp =>
  new RegExp(String.raw`\b${before}(\d+(?:\.\d+)?|[a-z]+)${after}\b`, 'gi')

const PLANT_CLAIMS: Claim<PlantAttack>[] = [
  { phrase: said('', ' bugs?'), says: 'the bugs one blow strikes', value: heads },
  { phrase: said('', ' heavy'), says: 'the bugs one blow strikes', value: heads },
  { phrase: said('sees ', ' cells'), says: 'the reach', value: reach },
  {
    phrase: said('the ', ' cells around it'),
    says: 'the cells of a ring',
    // a ring is the eight cells around its plant (rules.md, Coverage): a rule of the sim, not a datum
    value: (a) => (a.kind === 'ring' ? 8 : undefined),
  },
  {
    phrase: said('', ' the speed'),
    says: 'the slow factor',
    value: (a) => (a.kind === 'slow' ? a.factor : undefined),
  },
  { phrase: said('under ', ' health'), says: 'RULES.limpShare', value: (_a, rules) => rules.limpShare },
  {
    phrase: said('take ', ''),
    says: 'the limp multiplier',
    value: (a) => (a.kind === 'shot' ? a.limp : undefined),
  },
  {
    phrase: said('', ' to the limping'),
    says: 'the limp multiplier',
    value: (a) => (a.kind === 'shot' ? a.limp : undefined),
  },
]

/** The insect's ability of one kind, if it has one. */
const abilityOf = <K extends InsectAbility['kind']>(
  insect: InsectDef,
  kind: K,
): Extract<InsectAbility, { kind: K }> | undefined =>
  insect.abilities.find((a): a is Extract<InsectAbility, { kind: K }> => a.kind === kind)

const INSECT_CLAIMS: Claim<InsectDef>[] = [
  { phrase: said('shrugs ', ' off'), says: 'the armour', value: (insect) => insect.armour },
  {
    phrase: said('the ', ' most hurt'),
    says: 'the bugs one healer mends at once',
    value: (insect) => abilityOf(insect, 'heal')?.maxTargets,
  },
  {
    phrase: said('straight of ', ' cells'),
    says: 'the shortest straight a dash takes',
    value: (insect) => abilityOf(insect, 'dash')?.minCells,
  },
]

/** The side of a mud square: "three-by-three" is two numbers, each read by its own claim. */
const mudSide = (e: BonusEffect): number | undefined => (e.kind === 'mud' ? e.size : undefined)

const BONUS_CLAIMS: Claim<BonusEffect>[] = [
  { phrase: said('', '-by-'), says: 'the side of the mud square', value: mudSide },
  { phrase: said('-by-', ''), says: 'the side of the mud square', value: mudSide },
  {
    phrase: said('at ', '% of their speed'),
    says: 'the mud factor in percent',
    // to a tenth of a percent, so that 0.3 reads 30 and not 30.000000000000004
    value: (e) => (e.kind === 'mud' ? Math.round(e.factor * 1000) / 10 : undefined),
  },
  {
    phrase: said('', ' as fast'),
    says: 'the haste rate',
    value: (e) => (e.kind === 'haste' ? e.rate : undefined),
  },
]

/** A number word that states no number of the data, each with its reason. */
const FIGURES: { phrase: RegExp; why: string }[] = [
  { phrase: /\bhits one bug at a time\b/gi, why: 'the Aphid blurb speaks of any single-target plant' },
]

interface Text {
  where: string
  text: string
}

/** Each number a claim states in the text, with the number the data gives it, and the spans it covers. */
const readClaims = <Of>(
  { where, text }: Text,
  claims: Claim<Of>[],
  of: Of,
): { stated: string[]; covered: [number, number][] } => {
  const stated: string[] = []
  const covered: [number, number][] = []
  for (const claim of claims) {
    for (const match of text.matchAll(new RegExp(claim.phrase.source, `${claim.phrase.flags}d`))) {
      const written = match[1]
      const span = match.indices?.[1]
      if (written === undefined || span === undefined) continue
      const number = numberOf(written)
      if (number === undefined) continue // "the toughest bug": the phrase, but no number in it
      covered.push(span)
      stated.push(
        `${where}: "${match[0]}" states ${claim.says}: ${number}, the data ${claim.value(of, RULES)}`,
      )
      expect(claim.value(of, RULES), `${where}: "${match[0]}" states ${claim.says}`).toBe(number)
    }
  }
  return { stated, covered }
}

/** Each number word of the text that neither a claim nor a figure of speech accounts for. */
const unclaimed = ({ where, text }: Text, covered: [number, number][]): string[] => {
  const spans = [...covered]
  for (const figure of FIGURES) {
    for (const match of text.matchAll(figure.phrase)) spans.push([match.index, match.index + match[0].length])
  }
  return [...text.matchAll(NUMBER)]
    .filter((m) => !spans.some(([from, to]) => m.index >= from && m.index + m[0].length <= to))
    .map((m) => `${where}: "${m[0]}" is a number no claim of text.test.ts reads from the data`)
}

const plantTexts = Object.values(PLANTS).flatMap((plant) =>
  plant.tiers.flatMap((tier, t) => {
    const blurb = t === 0 ? [{ where: `${plant.id} blurb`, text: plant.blurb, attack: tier.attack }] : []
    return [...blurb, { where: `${plant.id} tier ${t + 1} note`, text: tier.note, attack: tier.attack }]
  }),
)

describe('the text says what the data does', () => {
  it.each(plantTexts)('$where: every number it names is the number the plant has', (entry) => {
    const { covered } = readClaims(entry, PLANT_CLAIMS, entry.attack)
    expect(unclaimed(entry, covered)).toEqual([])
  })

  it.each(Object.values(INSECTS))(
    '$id blurb: every number it names is the number the insect has',
    (insect) => {
      const entry = { where: `${insect.id} blurb`, text: insect.blurb }
      const { covered } = readClaims(entry, INSECT_CLAIMS, insect)
      expect(unclaimed(entry, covered)).toEqual([])
    },
  )

  it.each(Object.values(BONUSES))('$id blurb: every number it names is the number the bonus has', (bonus) => {
    const entry = { where: `${bonus.id} blurb`, text: bonus.blurb }
    const { covered } = readClaims(entry, BONUS_CLAIMS, bonus.effect)
    expect(unclaimed(entry, covered)).toEqual([])
  })
})

describe('the claims themselves', () => {
  const lash: PlantAttack = { kind: 'ring', damage: 5, interval: 1, targets: 2 }

  it('a claim whose number the data does not hold fails, and names the phrase', () => {
    const entry = { where: 'made-up note', text: 'Lashes three bugs' }
    expect(() => readClaims(entry, PLANT_CLAIMS, lash)).toThrow(/"three bugs" states the bugs one blow/)
    expect(readClaims({ ...entry, text: 'Lashes two bugs' }, PLANT_CLAIMS, lash).stated).toHaveLength(1)
  })

  it('a number word that no claim reads is reported, digits and multipliers too', () => {
    const entry = { where: 'made-up note', text: 'Lashes 2 foes, twice as hard, for four seconds' }
    const { covered } = readClaims(entry, PLANT_CLAIMS, lash)
    expect(unclaimed(entry, covered)).toEqual([
      'made-up note: "2" is a number no claim of text.test.ts reads from the data',
      'made-up note: "twice" is a number no claim of text.test.ts reads from the data',
      'made-up note: "four" is a number no claim of text.test.ts reads from the data',
    ])
  })

  it('a phrase of a claim with no number in it states nothing', () => {
    const entry = { where: 'made-up blurb', text: 'Strikes the toughest bug. Limping bugs take more.' }
    const { stated, covered } = readClaims(entry, PLANT_CLAIMS, lash)
    expect(stated).toEqual([])
    expect(unclaimed(entry, covered)).toEqual([])
  })

  it('a shot without a splash strikes one bug; with a splash, its cap', () => {
    const dart: PlantAttack = {
      kind: 'shot',
      minRange: 1,
      maxRange: 3,
      damage: 5,
      interval: 1,
      target: 'toughest',
      wallsBlock: true,
    }
    expect(heads(dart)).toBe(1)
    expect(heads({ ...dart, target: 'fullest', splash: 1, maxTargets: 5 })).toBe(5)
    expect(reach(dart)).toBe(3)
  })

  it("an insect's ability is read for its number: the healer's head count, the dash's straight", () => {
    const bug: InsectDef = {
      id: 'ant',
      name: 'Made-up Bug',
      blurb: '',
      hp: 10,
      speed: 1,
      bounty: 1,
      bites: 1,
      armour: 0,
      size: 0.5,
      abilities: [
        { kind: 'heal', radius: 1, perSecond: 2, maxTargets: 2 },
        { kind: 'dash', minCells: 5, speed: 2 },
      ],
      boss: false,
    }
    const entry = {
      where: 'made-up blurb',
      text: 'Mends the two most hurt bugs. Charges any straight of 5 cells.',
    }
    expect(readClaims(entry, INSECT_CLAIMS, bug).stated).toHaveLength(2)
    const three = { ...entry, text: 'Mends the three most hurt bugs.' }
    expect(() => readClaims(three, INSECT_CLAIMS, bug)).toThrow(
      /"the three most hurt" states the bugs one healer/,
    )
    const plain = { ...bug, abilities: [] }
    expect(() => readClaims(entry, INSECT_CLAIMS, plain)).toThrow(/states the bugs one healer mends/)
  })

  it("a bonus's effect is read for its number: both sides of a square, a percent, a rate", () => {
    const mud: BonusEffect = { kind: 'mud', size: 5, duration: 1, factor: 0.25 }
    const square = { where: 'made-up blurb', text: 'A five-by-five patch. Bugs wade at 25% of their speed.' }
    const { stated, covered } = readClaims(square, BONUS_CLAIMS, mud)
    expect(stated).toHaveLength(3)
    expect(unclaimed(square, covered)).toEqual([])
    const lopsided = { ...square, text: 'A five-by-three patch.' }
    expect(() => readClaims(lopsided, BONUS_CLAIMS, mud)).toThrow(/"-by-three" states the side of the mud/)
    const third = { ...square, text: 'Bugs wade at 33% of their speed.' }
    expect(() => readClaims(third, BONUS_CLAIMS, mud)).toThrow(/states the mud factor in percent/)
    const haste: BonusEffect = { kind: 'haste', duration: 1, rate: 1.5 }
    const twice = { ...square, text: 'Attacks twice as fast.' }
    expect(() => readClaims(twice, BONUS_CLAIMS, haste)).toThrow(/"twice as fast" states the haste rate/)
  })

  it('a number with a decimal part is read by its claim, so a note set right after a retune passes', () => {
    const far: PlantAttack = {
      kind: 'shot',
      minRange: 1,
      maxRange: 2.5,
      damage: 5,
      interval: 1,
      target: 'toughest',
      wallsBlock: true,
    }
    const entry = { where: 'made-up note', text: 'Sees 2.5 cells' }
    const { stated, covered } = readClaims(entry, PLANT_CLAIMS, far)
    expect(stated).toEqual(['made-up note: "Sees 2.5 cells" states the reach: 2.5, the data 2.5'])
    expect(unclaimed(entry, covered)).toEqual([])
    expect(() => readClaims(entry, PLANT_CLAIMS, { ...far, maxRange: 3 })).toThrow(/states the reach/)
  })
})
