const typedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayTag = Object.getOwnPropertyDescriptor(typedArrayProto, Symbol.toStringTag)?.get;
const typedArrayBuffer = Object.getOwnPropertyDescriptor(typedArrayProto, "buffer")?.get;
const typedArrayByteOffset = Object.getOwnPropertyDescriptor(typedArrayProto, "byteOffset")?.get;
const typedArrayByteLength = Object.getOwnPropertyDescriptor(typedArrayProto, "byteLength")?.get;

/**
 * Normalize a same-realm or cross-realm Uint8Array to a zero-copy current-realm Uint8Array view.
 * Uses ArrayBuffer.isView and intrinsic %TypedArray% getters so Int8Array, DataView, Uint8ClampedArray,
 * Object.create(Uint8Array.prototype), plain arrays, objects with spoofed Symbol.toStringTag, and
 * instances with shadowed buffer/byteOffset/byteLength properties are handled safely.
 */
export function toUint8Array(value: unknown): Uint8Array | undefined {
  if (!ArrayBuffer.isView(value)) return undefined;
  if (value instanceof Uint8Array) return value;
  if (
    typedArrayTag?.call(value) === "Uint8Array" &&
    typedArrayBuffer &&
    typedArrayByteOffset &&
    typedArrayByteLength
  ) {
    return new Uint8Array(
      typedArrayBuffer.call(value) as ArrayBufferLike,
      typedArrayByteOffset.call(value) as number,
      typedArrayByteLength.call(value) as number,
    );
  }
  return undefined;
}

/**
 * Copy a same-realm or cross-realm Uint8Array into a fresh current-realm Uint8Array.
 * Avoids calling value.slice(), which preserves a foreign realm's Uint8Array prototype.
 */
export function copyUint8Array(value: unknown): Uint8Array | undefined {
  const view = toUint8Array(value);
  if (!view) return undefined;
  const byteLength = typedArrayByteLength ? (typedArrayByteLength.call(view) as number) : view.byteLength;
  const copy = new Uint8Array(byteLength);
  copy.set(view);
  return copy;
}
