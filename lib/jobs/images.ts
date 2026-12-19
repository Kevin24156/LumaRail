import sharp from 'sharp';
import { MAX_IMAGE_BYTES } from '../video-config';

export type ImageExtension = 'jpg' | 'png' | 'webp';
export type ValidatedImage = { bytes: Uint8Array<ArrayBuffer>; ext: ImageExtension; mime: 'image/jpeg' | 'image/png' | 'image/webp' };
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
const validDimensions = (w: number, h: number) => w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 16000000;

// Inspect actual encoded headers/dimensions. This is not a full codec decode.
export function identifyImage(b: Uint8Array): { ext: ImageExtension; mime: ValidatedImage['mime'] } | null {
  if (b.length < 24 || b.length > MAX_IMAGE_BYTES) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if ([137,80,78,71,13,10,26,10].every((v,i) => b[i] === v) && d.getUint32(8) === 13 && ascii(b,12,4) === 'IHDR') {
    if (b.length >= 45 && ascii(b,b.length-8,4) === 'IEND' && validDimensions(d.getUint32(16),d.getUint32(20))) return { ext:'png', mime:'image/png' };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[b.length-2] === 0xff && b[b.length-1] === 0xd9) {
    const frames = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i++] !== 0xff) return null;
      while (b[i] === 0xff) i++;
      const marker = b[i++];
      if (marker === 0xda || marker === 0xd9 || i + 2 > b.length) return null;
      const length = d.getUint16(i);
      if (length < 2 || i + length > b.length) return null;
      if (frames.has(marker)) return length >= 8 && validDimensions(d.getUint16(i+5),d.getUint16(i+3)) ? { ext:'jpg',mime:'image/jpeg' } : null;
      i += length;
    }
    return null;
  }
  if (ascii(b,0,4) === 'RIFF' && ascii(b,8,4) === 'WEBP' && d.getUint32(4,true) + 8 === b.length) {
    const type = ascii(b,12,4), size = d.getUint32(16,true);
    if (size + 20 > b.length) return null;
    let w = 0, h = 0;
    if (type === 'VP8X' && size === 10 && b.length >= 30 && !(b[20] & 2)) {
      w = 1 + b[24] + (b[25] << 8) + (b[26] << 16); h = 1 + b[27] + (b[28] << 8) + (b[29] << 16);
    } else if (type === 'VP8 ' && size >= 10 && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) {
      w = d.getUint16(26,true) & 0x3fff; h = d.getUint16(28,true) & 0x3fff;
    } else if (type === 'VP8L' && size >= 5 && b[20] === 0x2f) {
      const dimensions = d.getUint32(21,true); w = 1 + (dimensions & 0x3fff); h = 1 + ((dimensions >>> 14) & 0x3fff);
    }
    if (validDimensions(w,h)) return { ext:'webp',mime:'image/webp' };
  }
  return null;
}

export async function validateImage(file: File): Promise<ValidatedImage | null> {
  if (file.size < 24 || file.size > MAX_IMAGE_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const identified = identifyImage(bytes);
  if (!identified || file.type !== identified.mime) return null;
  // Fully decode, apply orientation and strip EXIF/GPS and extra payloads.
  try {
    const decoded = sharp(bytes, { failOn: 'warning', limitInputPixels: 16000000, animated: false });
    const meta = await decoded.metadata();
    if ((meta.pages ?? 1) !== 1 || meta.format !== (identified.ext === 'jpg' ? 'jpeg' : identified.ext)) return null;
    const clean = await decoded.autoOrient().toBuffer();
    if (clean.byteLength > MAX_IMAGE_BYTES || identifyImage(clean)?.mime !== identified.mime) return null;
    return { bytes: new Uint8Array(clean), ...identified };
  } catch { return null; }
}
