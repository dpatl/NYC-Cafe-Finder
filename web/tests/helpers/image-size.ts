// Task 452 (moved here by task 461): the size of a committed screenshot.
// Test-only.

/** Width and height of a PNG or WebP, or null. */
export function sizeOf(file: Buffer): { width: number; height: number } | null {
  if (file.toString("latin1", 1, 4) === "PNG") {
    return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
  }
  if (file.toString("latin1", 8, 12) !== "WEBP") return null;
  switch (file.toString("latin1", 12, 16)) {
    case "VP8X":
      return {
        width: file.readUIntLE(24, 3) + 1,
        height: file.readUIntLE(27, 3) + 1,
      };
    case "VP8L": {
      const bits = file.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    default:
      return {
        width: file.readUInt16LE(26) & 0x3fff,
        height: file.readUInt16LE(28) & 0x3fff,
      };
  }
}
