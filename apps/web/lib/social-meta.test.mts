import assert from "node:assert/strict";
import { test } from "node:test";
import { cardSize, pages, parseCard, resolveSiteOrigin, siteOrigin, socialMetadata } from "./social-meta.ts";

test("social URLs use the configured origin without paths, credentials, query strings or fragments", () => {
  assert.equal(resolveSiteOrigin("https://site.test/a?token=private#section"), "https://site.test");
  assert.equal(resolveSiteOrigin("", "http://localhost:3000/"), "http://localhost:3000");
  assert.equal(
    resolveSiteOrigin(undefined, "https://user:pass@site.test", "file:///test", "javascript:void(0)", "/relative"),
    "https://xpunksonchain.netlify.app",
  );
});

test("only editorial cards and all 10,000 canonical punk records resolve", () => {
  for (const page of pages) assert.equal(parseCard(`${page}.png`), page);
  for (let id = 10000; id <= 19999; id++) assert.equal(parseCard(`${id}.png`), id);
  for (const path of [
    "9999.png", "20000.png", "010000.png", "10000", "10000.jpg", "1e004.png",
    "10000-migrated.png", "0x1234.png", "random.png", "home.png.png", "constructor.png", "../home.png",
  ]) {
    assert.equal(parseCard(path), null, path);
  }
});

test("Open Graph and X reference the same large, accessible image for each destination", () => {
  const examples = [
    ["home", "/"], ["project", "/project"], ["collection", "/collection"],
    ["migration", "/migration"], ["migrate", "/migrate"], [18124, "/punk/18124"],
  ] as const;
  for (const [card, path] of examples) {
    const meta = socialMetadata(card, "Page title", "Description", "Image description");
    const image = { ...cardSize, alt: "Image description", url: `${siteOrigin}/social/${card}.png` };
    assert.equal(meta.alternates?.canonical, siteOrigin + path);
    assert.equal(meta.openGraph?.url, siteOrigin + path);
    assert.deepEqual(meta.openGraph?.images, [{ ...image, type: "image/png" }]);
    assert.ok(meta.twitter && "card" in meta.twitter);
    assert.equal(meta.twitter.card, "summary_large_image");
    assert.deepEqual(meta.twitter.images, [image]);
    assert.equal(meta.openGraph?.title, meta.twitter.title);
    assert.equal(meta.openGraph?.description, meta.twitter.description);
  }
});
