import { failure } from "../platform/http";
const max = 5242880;
// Validate container signatures and bounded image dimensions; evidence is always downloaded as an attachment.
export function validateEvidence(data: unknown, type: string): Buffer {
  if (!Buffer.isBuffer(data) || data.length < 16 || data.length > max)
    throw failure(400, "INVALID_DISPUTE_EVIDENCE");
  let valid = false;
  if (
    type === "image/png" &&
    data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  ) {
    let offset = 8,
      first = true,
      ended = false,
      hasData = false;
    while (offset + 12 <= data.length) {
      const size = data.readUInt32BE(offset),
        kind = data.toString("ascii", offset + 4, offset + 8);
      if (size > max || offset + 12 + size > data.length) break;
      if (first) {
        if (kind !== "IHDR" || size !== 13) break;
        const w = data.readUInt32BE(offset + 8),
          h = data.readUInt32BE(offset + 12);
        if (!w || !h || w * h > 20000000) break;
        first = false;
      }
      if (kind === "IDAT") hasData = true;
      offset += size + 12;
      if (kind === "IEND") {
        ended = size === 0 && offset === data.length;
        break;
      }
    }
    valid = ended && hasData;
  } else if (
    type === "image/jpeg" &&
    data[0] === 255 &&
    data[1] === 216 &&
    data.at(-2) === 255 &&
    data.at(-1) === 217
  ) {
    let offset = 2;
    while (offset + 4 < data.length) {
      if (data[offset++] !== 255) break;
      let marker = data[offset++];
      while (marker === 255 && offset < data.length) marker = data[offset++];
      if (marker === 0xda) break;
      const len = data.readUInt16BE(offset);
      if (len < 2 || offset + len > data.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && len >= 8) {
        const h = data.readUInt16BE(offset + 3),
          w = data.readUInt16BE(offset + 5);
        valid = w > 0 && h > 0 && w * h <= 20000000;
        break;
      }
      offset += len;
    }
  } else if (type === "application/pdf") {
    const text = data.toString("latin1");
    valid =
      /^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(text) &&
      /%%EOF\s*$/.test(text) &&
      /\d+\s+\d+\s+obj\b/.test(text) &&
      text.includes("endobj");
  }
  if (!valid) throw failure(400, "INVALID_DISPUTE_EVIDENCE");
  return data;
}
