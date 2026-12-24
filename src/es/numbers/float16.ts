// `Math.f16round`, and `getFloat16` and `setFloat16` of DataView (ES2025)
import { define } from "#es/shared/define.ts";
import { apply } from "#es/shared/reflect.ts";

import { bitsOf, numberOf, rounded } from "./half-precision.ts";

/** Adds them where the engine lacks them. */
export function install() {
  const { getUint16, setUint16 } = DataView.prototype;
  define({
    target: Math,
    members: {
      f16round: (value: number) => rounded(+value)
    }
  });
  define({
    target: DataView.prototype,
    members: {
      getFloat16(byteOffset: number, isLittleEndian: unknown = false) {
        return numberOf(apply(getUint16, this, [byteOffset, isLittleEndian]));
      },
      setFloat16(byteOffset: number, value: number, isLittleEndian: unknown = false) {
        // The engine converts the value once it has checked the place, and only then may a conversion of it run
        apply(setUint16, this, [byteOffset, { valueOf: () => bitsOf(+value) }, isLittleEndian]);
      }
    }
  });
}
