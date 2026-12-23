// Rebuild the static Next.js icons from the header artwork on its native grid.
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import paths from "../components/site/brand-mark.json" with { type: "json" };

const shapes = Object.entries(paths).map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24">${shapes.join("")}</svg>`;
const pixels = await sharp(Buffer.from(svg)).removeAlpha().png().toBuffer();

for (const [file, size] of [["icon.png", 96], ["apple-icon.png", 180]]) {
  await sharp(pixels)
    .resize(size, size, { kernel: "nearest" })
    .png({ compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(`../app/${file}`, import.meta.url)));
}
