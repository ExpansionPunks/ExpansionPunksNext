// Run against a local production build. The second URL is the build's public origin.
// node scripts/check-social.mjs http://127.0.0.1:3000 https://expansionpunks.com
import assert from "node:assert/strict";

const local = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
const origin = new URL(process.argv[3] ?? "https://expansionpunks.com").origin;
const pages = ["home", "collection", "migration", "migrate", "project"];
const ids = [10000, 10237, 12079, 12238, 13494, 14441, 18124, 19999];

async function request(path, agent = "Twitterbot/1.0") {
  const res = await fetch(new URL(path, local), {
    headers: { "User-Agent": agent }, redirect: "manual", signal: AbortSignal.timeout(20000),
  });
  assert.equal(res.status, 200, `${path} returned ${res.status} for ${agent}`);
  return res;
}

async function checkPage(name, agent) {
  const path = typeof name === "number" ? `/punk/${name}` : name === "home" ? "/" : `/${name}`;
  const res = await request(path, agent);
  const html = await res.text();
  const head = html.split("</head>")[0];
  const meta = (key) => {
    const tags = [...head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)"/g)]
      .filter((match) => match[1] === key);
    assert.equal(tags.length, 1, `${path} needs one ${key} in the head for ${agent}`);
    return tags[0][2];
  };
  assert.equal(new URL(meta("og:url")).href, origin + path);
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.equal(meta("og:image"), `${origin}/social/${name}.png`);
  for (const field of ["image", "image:alt", "title", "description"]) {
    assert.equal(meta("og:" + field), meta("twitter:" + field));
  }
  if (typeof name === "number") {
    assert.ok(meta("og:image:alt").includes(`#${name}`));
    const draft = html.match(/href="(https:\/\/x\.com\/intent\/tweet\?[^"]+)"/)?.[1];
    assert.ok(draft, `Missing X link on ${path}`);
    assert.equal(new URL(draft.replaceAll("&amp;", "&")).searchParams.get("url"), origin + path);
  }
}

// Overlapping portraits previously exposed an image cache race in the SVG renderer.
const cards = [...pages, ...ids];
const images = await Promise.all(cards.map(async (name) => {
  const res = await request(`/social/${name}.png`);
  assert.equal(res.headers.get("content-type")?.split(";")[0], "image/png");
  const png = Buffer.from(await res.arrayBuffer());
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  return png.toString("base64");
}));
assert.equal(new Set(images).size, cards.length, "Duplicate preview images");
for (const agent of ["Twitterbot/1.0", "Discordbot/2.0"]) {
  for (const name of cards) await checkPage(name, agent);
}
for (const name of ["9999", "20000", "10000-migrated", "unknown"]) {
  const res = await fetch(new URL(`/social/${name}.png`, local));
  assert.equal(res.status, 404);
}
console.log(`${cards.length} distinct PNGs, both crawler previews and invalid routes passed.`);
