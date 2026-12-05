// What a file really is, from its first bytes (never trust the name or the browser's type).
const SIGNATURES = [
  { type: 'application/pdf', ext: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { type: 'image/jpeg', ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { type: 'image/png', ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

export function sniffFileType(buf) {
  if (!buf?.length) return null;
  return SIGNATURES.find((s) => s.bytes.every((b, i) => buf[i] === b)) ?? null;
}

export const isImage = (type) => type.startsWith('image/');
