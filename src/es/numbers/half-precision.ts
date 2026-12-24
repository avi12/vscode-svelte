// Numbers of 16 bits: a sign, five bits of exponent and ten of digits
const SMALLEST_NORMAL = 2 ** -14;
const LARGEST = 65_504;
/** The distance from 1 to the next number. */
const STEP = 2 ** -10;
const SMALLEST = SMALLEST_NORMAL * STEP;
/** Multiplied by this, the digits that the number loses fall off the end of a 64-bit one, rounded as they must be. */
const ROUNDING = 1 + STEP / Number.EPSILON;

const SIGN_BIT = 0x80_00;
const INFINITY_BITS = 0x7c_00;
const NAN_BITS = 0x7e_00;
const DIGIT_BITS = 10;
const DIGIT_COUNT = 1024;
const DIGIT_MASK = DIGIT_COUNT - 1;
const EXPONENT_MASK = 31;
const EXPONENT_BIAS = 15;

/** The number of 16 bits nearest to a number, halves to the even one. */
export function rounded(value: number) {
  const size = Math.abs(value);
  const isExact = size === 0 || !Number.isFinite(value);
  if (isExact) {
    return value;
  }

  const sign = Math.sign(value);
  if (size < SMALLEST_NORMAL) {
    // Added to 1 / EPSILON, a number loses what is behind its point
    return sign * (size / SMALLEST + 1 / Number.EPSILON - 1 / Number.EPSILON) * SMALLEST;
  }

  const wide = size * ROUNDING;
  const result = wide - (wide - size);
  const isTooLarge = result > LARGEST || Number.isNaN(result);
  return sign * (isTooLarge ? Infinity : result);
}

/** The bits of the number of 16 bits nearest to a number. */
export function bitsOf(value: number) {
  if (Number.isNaN(value)) {
    return NAN_BITS;
  }

  const near = rounded(value);
  const size = Math.abs(near);
  const isNegative = near < 0 || Object.is(near, -0);
  const sign = isNegative ? SIGN_BIT : 0;
  if (size === Infinity) {
    return sign | INFINITY_BITS;
  }

  if (size < SMALLEST_NORMAL) {
    return sign | (size / SMALLEST);
  }

  const exponent = Math.floor(Math.log2(size));
  const digits = (size / 2 ** exponent - 1) * DIGIT_COUNT;
  return sign | ((exponent + EXPONENT_BIAS) << DIGIT_BITS) | digits;
}

/** The number that 16 bits are. */
export function numberOf(bits: number) {
  const sign = bits & SIGN_BIT ? -1 : 1;
  const exponent = (bits >> DIGIT_BITS) & EXPONENT_MASK;
  const digits = bits & DIGIT_MASK;
  switch (exponent) {
    case 0:
      return sign * digits * SMALLEST;
    case EXPONENT_MASK:
      return digits === 0 ? sign * Infinity : Number.NaN;
    default:
      return sign * (1 + digits * STEP) * 2 ** (exponent - EXPONENT_BIAS);
  }
}
