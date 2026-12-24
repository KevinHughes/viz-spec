// Finds flashes that can trigger seizures, by the limits of WCAG 2.3.1 ("Three Flashes or Below Threshold"):
// https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html
//
// - A flash is a pair of opposing changes in relative luminance, by 10% of the maximum or more, where the darker side
//   is below 0.80. A red flash is a pair of opposing changes to or from a saturated red.
// - Up to three in any second are allowed. More are allowed only while they cover at most a quarter of any 10 degrees
//   of the view.
//
// How large a picture looks depends on the screen and the distance. This takes one that is 30 degrees wide: the 10
// degrees are then a field a third of the picture's width by a third of its height, which can be anywhere in it.
// Patterns finer than 0.1 degrees don't count, so colors are first averaged over blocks of about that size.
//
// WCAG counts what flashes "concurrently". Here, that is a connected area in which the light changes the same way within
// `TOGETHER` seconds. So stripes that move across the picture aren't a flash, unless they are so wide or fast that a
// large area changes at once.

/** More than this in a second is too many. */
export const MOST_FLASHES = 3
/** Of a field. More than this is too large. */
export const LARGEST_AREA = 0.25
const LIGHT_CHANGE = 0.1
/** Changes between two levels that are both at least this bright don't count. */
const BRIGHT = 0.8
/** In red minus green minus blue. */
const RED_CHANGE = 20 / 320
/** The share of red in the sum of red, green and blue. */
const SATURATED = 0.8
/** Fields in the picture's width and in its height. */
const FIELDS = 3
/** Seconds. */
const TOGETHER = 1 / 15
/** Changes that are remembered for each block, and so twice the number of flashes in a second that can be told apart. */
const REMEMBERED = 32

export interface Flashes {
  /** The most flashes within a second that cover more than `LARGEST_AREA` of some field. */
  count: number
  /** The last picture of that second, from 0. */
  frame: number
  /** The largest part of a field that they cover at that moment, from 0 to 1. */
  area: number
  /** How many of the pictures end a second with more than `MOST_FLASHES`. */
  framesOver: number
}

export interface FlashReport { light: Flashes; red: Flashes }

export const isTooMuch = ({ count }: Flashes): boolean => count > MOST_FLASHES

/** Takes one picture after the other, all of the same size, and `rate` of them for each second. */
export class FlashMeter {
  private readonly columns: number
  private readonly rows: number
  private readonly light: ChangeCounter
  private readonly red: ChangeCounter
  private readonly luminance: Float32Array
  private readonly redness: Float32Array
  private readonly saturated: Uint8Array
  private readonly width: number
  private readonly block: number

  /** `block` is the size of the blocks in pixels. Pixels at the right and bottom that don't fill one are left out. */
  constructor(width: number, height: number, rate: number, block = Math.max(1, Math.round(width / 300))) {
    this.width = width
    this.block = block
    this.columns = Math.floor(width / block)
    this.rows = Math.floor(height / block)
    const count = this.columns * this.rows
    this.luminance = new Float32Array(count)
    this.redness = new Float32Array(count)
    this.saturated = new Uint8Array(count)
    this.light = new ChangeCounter(this.columns, this.rows, rate, LIGHT_CHANGE)
    this.red = new ChangeCounter(this.columns, this.rows, rate, RED_CHANGE)
  }

  /** `pixels` has 4 bytes for each: red, green, blue and one that is ignored. */
  add(pixels: Uint8Array): void {
    const { width, block, columns, rows, luminance, redness, saturated } = this
    const share = 1 / block ** 2
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        let [r, g, b] = [0, 0, 0]
        for (let y = 0; y < block; y++) {
          let at = ((row * block + y) * width + column * block) * 4
          for (let x = 0; x < block; x++, at += 4) {
            r += LINEAR[pixels[at]]
            g += LINEAR[pixels[at + 1]]
            b += LINEAR[pixels[at + 2]]
          }
        }
        luminance[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) * share
        redness[i] = Math.max(0, r - g - b) * share
        saturated[i] = r > 0 && r >= SATURATED * (r + g + b) ? 1 : 0
      }
    }
    this.light.add(luminance, (from, to) => Math.min(from, to) < BRIGHT)
    this.red.add(redness, (_from, _to, wasSaturated, isSaturated) => wasSaturated || isSaturated, saturated)
  }

  report(): FlashReport {
    return { light: { ...this.light.worst }, red: { ...this.red.worst } }
  }
}

/** How much light each value of a pixel gives. */
const LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const part = value / 255
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
})

type Counts = (from: number, to: number, wasSaturated: boolean, isSaturated: boolean) => boolean

/** Counts changes up and down by at least `least` in a grid of blocks. */
class ChangeCounter {
  readonly worst: Flashes = { count: 0, frame: 0, area: 0, framesOver: 0 }
  private readonly together: number
  private readonly regions: Regions
  private frame = -1
  /** The highest value since the last change up, or the lowest since the last change down. */
  private readonly extreme: Float32Array
  private readonly wasSaturated: Uint8Array
  /** 1 after a change up, -1 after one down, and 0 before the first. */
  private readonly direction: Int8Array
  /** The picture of the last change, if it counts. */
  private readonly changed: Int32Array
  /** The last changes that were part of a large one: a ring for each block, with how many there were in all. */
  private readonly pictures: Int32Array
  private readonly total: Int32Array
  private readonly lastDirection: Int8Array
  private readonly mask: Uint8Array

  private readonly rate: number
  private readonly least: number

  constructor(columns: number, rows: number, rate: number, least: number) {
    this.rate = rate
    this.least = least
    this.together = Math.max(1, Math.round(TOGETHER * rate))
    this.regions = new Regions(columns, rows)
    const count = columns * rows
    this.extreme = new Float32Array(count)
    this.wasSaturated = new Uint8Array(count)
    this.direction = new Int8Array(count)
    this.changed = new Int32Array(count).fill(-1e9)
    this.pictures = new Int32Array(count * REMEMBERED).fill(-1e9)
    this.total = new Int32Array(count)
    this.lastDirection = new Int8Array(count)
    this.mask = new Uint8Array(count)
  }

  add(values: Float32Array, counts: Counts, saturated?: Uint8Array): void {
    const frame = ++this.frame
    if (frame === 0) {
      this.extreme.set(values)
      if (saturated) this.wasSaturated.set(saturated)
      return
    }
    this.findChanges(values, counts, saturated)
    const isNew = [this.keepLarge(1), this.keepLarge(-1)].includes(true)
    this.findWorst(isNew)
  }

  private findChanges(values: Float32Array, counts: Counts, saturated?: Uint8Array) {
    const { frame, least, extreme, wasSaturated, direction, changed } = this
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      const from = extreme[i]
      const way = value > from ? 1 : -1
      const isSaturated = saturated ? saturated[i] : 0
      if (way === direction[i] || value === from) {
        extreme[i] = value
        wasSaturated[i] = isSaturated
      } else if (Math.abs(value - from) >= least) {
        changed[i] = counts(from, value, wasSaturated[i] === 1, isSaturated === 1) ? frame : -1e9
        direction[i] = way
        extreme[i] = value
        wasSaturated[i] = isSaturated
      }
    }
  }

  /** Remembers the changes that happen together over a large area. Returns whether there are any. */
  private keepLarge(way: 1 | -1): boolean {
    const { frame, together, direction, changed, mask, regions, pictures, total, lastDirection } = this
    let found = 0
    let hasNew = false
    for (let i = 0; i < mask.length; i++) {
      const isIn = direction[i] === way && frame - changed[i] < together
      mask[i] = isIn ? 1 : 0
      if (isIn) found++
      if (isIn && changed[i] === frame) hasNew = true
    }
    if (!hasNew || !regions.canBeLarge(found)) return false
    let isKept = false
    regions.findLarge(mask, (i) => {
      // Already there, or the change between this one and the last wasn't part of a large one.
      if (lastDirection[i] === way) return
      lastDirection[i] = way
      pictures[i * REMEMBERED + (total[i]++ % REMEMBERED)] = frame
      isKept = true
    })
    return isKept
  }

  /** Looks for an area with more flashes in the second that ends here than in any before. Only new changes can make one. */
  private findWorst(isNew: boolean) {
    const { worst, frame } = this
    if (isNew) {
      let isMore = false
      for (let area; worst.count < REMEMBERED / 2 && (area = this.areaWith(worst.count + 1)) > 0; isMore = true) {
        Object.assign(worst, { count: worst.count + 1, frame, area })
      }
      if (!isMore && worst.count > 0) {
        const area = this.areaWith(worst.count)
        if (area > worst.area) Object.assign(worst, { frame, area })
      }
    }
    if (isTooMuch(worst) && this.areaWith(MOST_FLASHES + 1) > 0) worst.framesOver++
  }

  /** The largest part of a field where each block had at least this many flashes in the last second, or 0 if it is small. */
  private areaWith(flashes: number): number {
    const { frame, rate, mask, regions, pictures, total } = this
    const changes = flashes * 2
    let found = 0
    for (let i = 0; i < mask.length; i++) {
      const isIn = total[i] >= changes && frame - pictures[i * REMEMBERED + ((total[i] - changes) % REMEMBERED)] < rate
      mask[i] = isIn ? 1 : 0
      if (isIn) found++
    }
    return regions.canBeLarge(found) ? regions.findLarge(mask) : 0
  }
}

/** Finds connected areas that cover too much of some field. */
class Regions {
  private readonly columns: number
  private readonly rows: number
  private readonly fieldColumns: number
  private readonly fieldRows: number
  private readonly members: Int32Array
  /** For each block, how many of the region's are above and to the left of it, itself included. Has an empty row and column. */
  private readonly sums: Int32Array

  constructor(columns: number, rows: number) {
    this.columns = columns
    this.rows = rows
    this.fieldColumns = Math.max(1, Math.round(columns / FIELDS))
    this.fieldRows = Math.max(1, Math.round(rows / FIELDS))
    this.members = new Int32Array(columns * rows)
    this.sums = new Int32Array((columns + 1) * (rows + 1))
  }

  canBeLarge(blocks: number): boolean {
    return blocks > LARGEST_AREA * this.fieldColumns * this.fieldRows
  }

  /**
   * Calls `visit` for each block of each region that is too large, and returns the largest part of a field that one of
   * them covers, or 0. Clears `mask`.
   */
  findLarge(mask: Uint8Array, visit?: (block: number) => void): number {
    const { columns, members } = this
    let largest = 0
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start]) continue
      let count = 0
      const take = (block: number) => {
        if (!mask[block]) return
        mask[block] = 0
        members[count++] = block
      }
      take(start)
      for (let i = 0; i < count; i++) {
        const block = members[i]
        const column = block % columns
        if (column > 0) take(block - 1)
        if (column < columns - 1) take(block + 1)
        if (block >= columns) take(block - columns)
        if (block < mask.length - columns) take(block + columns)
      }
      if (!this.canBeLarge(count)) continue
      const area = this.mostInField(count)
      if (area <= LARGEST_AREA) continue
      largest = Math.max(largest, area)
      if (visit) for (let i = 0; i < count; i++) visit(members[i])
    }
    return largest
  }

  private mostInField(count: number): number {
    const { columns, rows, fieldColumns, fieldRows, members, sums } = this
    const wide = columns + 1
    sums.fill(0)
    for (let i = 0; i < count; i++) {
      const block = members[i]
      sums[(Math.floor(block / columns) + 1) * wide + (block % columns) + 1] = 1
    }
    let most = 0
    for (let row = 1; row <= rows; row++) {
      for (let column = 1; column <= columns; column++) {
        const at = row * wide + column
        sums[at] += sums[at - 1] + sums[at - wide] - sums[at - wide - 1]
        if (row < fieldRows || column < fieldColumns) continue
        const above = at - fieldRows * wide
        most = Math.max(most, sums[at] - sums[above] - sums[at - fieldColumns] + sums[above - fieldColumns])
      }
    }
    return most / (fieldColumns * fieldRows)
  }
}
