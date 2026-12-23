// 24x24 RGBA pixel helpers shared by the Sibling and Verify views. Browser only.

export const SIZE = 24;
export const PIXELS = SIZE * SIZE;

/** Decode a same-origin 24x24 PNG to raw pixels, ignoring any embedded colour profile. */
export async function loadImagePixels(src: string): Promise<ImageData> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`image fetch failed: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none" });
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE);
}

const AMBER = [0xff, 0xbf, 0x00];

/**
 * The Verification section's difference view: the image dimmed to a third, on the
 * amber ground, with every pixel in the mask painted pink.
 */
export function markDifference(base: ImageData, mask: boolean[]): ImageData {
  const out = new ImageData(SIZE, SIZE);
  for (let p = 0; p < PIXELS; p++) {
    const i = p * 4;
    const a = base.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      out.data[i + c] = mask[p] ? (c === 1 ? 0 : 255) : (base.data[i + c] * a + AMBER[c] * (1 - a)) / 3;
    }
    out.data[i + 3] = 255;
  }
  return out;
}

/** 576 bits, row-major, most significant bit first. */
export function decodeMask(base64: string): boolean[] {
  const bytes = atob(base64);
  const bits: boolean[] = [];
  for (let i = 0; i < PIXELS; i++) bits.push(((bytes.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1) === 1);
  return bits;
}
