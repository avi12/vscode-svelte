// `Math.sumPrecise` (ES2026)
import { define } from "#es/shared/define.ts";
import { shown } from "#es/shared/values.ts";

/** How many bits a number keeps; what it loses beyond them is rounded to the even neighbour. */
const PRECISION = 53n;
/** How many bits a digit of {@link HEX_RADIX} has. */
const DIGIT_BITS = 4;
const HEX_RADIX = 16;
/** More bits than {@link PRECISION}, so that the last of them can stand for all that follow. */
const ROUNDING_BITS = 64;
/** The exponent of the smallest number, which every other is a multiple of. */
const SMALLEST_EXPONENT = -1074;
const EXPONENT_SHIFT = 20;
const EXPONENT_MASK = 0x7_ff;
const HIGH_MASK = 0xf_ff_ff;
/** The bit that a number has without writing it, unless it is subnormal. */
const IMPLICIT_BIT = 0x10_00_00;
const LOW_BITS = 32n;
const DOUBLE_SIZE = 8;
const LOW_OFFSET = 4;
/** So many low halves of 32 bits fit the 53 bits of a counter. */
const MOST_BEFORE_CARRY = 2_097_152;

/** The two halves of a sum of digits, as whole numbers. */
interface Halves {
  low: number;
  high: number;
}

/** The sum of any numbers but infinities and NaN, exact until it is read. */
class ExactSum {
  readonly #view = new DataView(new ArrayBuffer(DOUBLE_SIZE));
  /** The sums of the digits by exponent, each in two halves. */
  readonly #halves = new Map<number, Halves>();
  /** What the halves had summed up to before they could overflow, as a multiple of the smallest number. */
  #carried = 0n;
  #count = 0;

  add(value: number) {
    this.#view.setFloat64(0, value);
    const top = this.#view.getUint32(0);
    const exponent = (top >>> EXPONENT_SHIFT) & EXPONENT_MASK;
    const sign = value < 0 ? -1 : 1;
    // A subnormal number has the exponent 0 and the scale of 1
    const scale = Math.max(exponent, 1);
    const high = (top & HIGH_MASK) + (exponent === 0 ? 0 : IMPLICIT_BIT);
    const halves = this.#halves.get(scale) ?? {
      low: 0,
      high: 0
    };
    halves.low += sign * this.#view.getUint32(LOW_OFFSET);
    halves.high += sign * high;
    this.#halves.set(scale, halves);
    this.#count++;

    if (this.#count === MOST_BEFORE_CARRY) {
      this.#carry();
    }
  }

  #carry() {
    for (const [scale, { low, high }] of this.#halves) {
      this.#carried += ((BigInt(high) << LOW_BITS) + BigInt(low)) << BigInt(scale - 1);
    }

    this.#halves.clear();
    this.#count = 0;
  }

  /** The number nearest to the sum. */
  rounded() {
    this.#carry();
    const sign = this.#carried < 0n ? -1 : 1;
    const magnitude = this.#carried < 0n ? -this.#carried : this.#carried;
    if (magnitude < 1n << PRECISION) {
      return sign * Number(magnitude) * Number.MIN_VALUE;
    }

    const length = magnitude.toString(HEX_RADIX).length * DIGIT_BITS;
    const dropped = Math.max(length - ROUNDING_BITS, 0);
    const kept = magnitude >> BigInt(dropped);
    const isInexact = kept << BigInt(dropped) !== magnitude;
    // The last of the kept bits only decides a tie, so it can say that something was dropped after it
    return sign * Number(isInexact ? kept | 1n : kept) * 2 ** (dropped + SMALLEST_EXPONENT);
  }
}

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: Math,
    members: {
      sumPrecise(items: Iterable<unknown>) {
        const exact = new ExactSum();
        // Both infinities make NaN, one alone wins over every number, and only negative zeros make a negative zero
        let special = -0;
        let isZero = true;
        for (const item of items) {
          if (typeof item !== "number") {
            throw new TypeError(`${shown(item)} is not a number`);
          }

          const isCounted = Number.isFinite(item) && item !== 0;
          if (isCounted) {
            isZero = false;
            exact.add(item);
          } else {
            special += item;
          }
        }

        const isDecided = isZero || !Number.isFinite(special);
        return isDecided ? special : exact.rounded();
      }
    }
  });
}
