// Turn each trait layer PNG into SVG path runs, one path per colour, for the
// share cards. The image renderer in newer Next.js drops PNGs nested inside an
// SVG, so the portraits draw from these paths instead.
// Run after the layers change: node scripts/build-layer-paths.mjs
import { readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const dir = fileURLToPath(new URL("../public/collection/layers/", import.meta.url));
const out = fileURLToPath(new URL("../components/site/layer-paths.json", import.meta.url));
const hex = (n) => n.toString(16).padStart(2, "0");

const result = {};
for (const file of (await readdir(dir)).filter((f) => f.endsWith(".png")).sort()) {
  const { data, info } = await sharp(dir + file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== 24 || info.height !== 24) throw new Error(`${file} is ${info.width}x${info.height}`);
  const paths = {};
  for (let y = 0; y < 24; y++) {
    let x = 0;
    while (x < 24) {
      const i = (y * 24 + x) * 4;
      if (data[i + 3] === 0) { x++; continue; }
      const key = hex(data[i]) + hex(data[i + 1]) + hex(data[i + 2]) + hex(data[i + 3]);
      let w = 1;
      while (x + w < 24 && data.readUInt32BE(i + w * 4) === data.readUInt32BE(i)) w++;
      paths[key] = (paths[key] ?? "") + `M${x} ${y}h${w}v1h-${w}z`;
      x += w;
    }
  }
  result[file] = paths;
}
await writeFile(out, JSON.stringify(result) + "\n");
console.log(`${Object.keys(result).length} layers -> ${out}`);
