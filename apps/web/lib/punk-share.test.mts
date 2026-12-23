import assert from "node:assert/strict";
import { test } from "node:test";
import { punkShare } from "./punk-share.ts";

test("the public record and X draft never inherit private query or fragment data", () => {
  const { url, intent } = punkShare("https://example.com/migrate?account=0x123#rewards", 10000, "record");
  const draft = new URL(intent);
  assert.equal(url, "https://example.com/punk/10000");
  assert.equal(draft.origin + draft.pathname, "https://x.com/intent/tweet");
  assert.equal(draft.searchParams.get("url"), url);
  assert.match(draft.searchParams.get("text")!, /#10000 .*24 × 24/);
  assert.equal(draft.hash, "");
  assert.doesNotMatch(intent, /account|0x123|rewards|moved|onchain/);
});

test("a confirmed share highlights only the chosen punk with the same permanent record link", () => {
  const origin = "https://xpunksonchain.netlify.app";
  const share = punkShare(origin, 19999, "receipt");
  const draft = new URL(share.intent);
  assert.equal(share.url, punkShare(origin, 19999, "record").url);
  assert.equal(draft.searchParams.get("url"), origin + "/punk/19999");
  assert.match(draft.searchParams.get("text")!, /#19999 onchain/);
  assert.deepEqual([...draft.searchParams.keys()], ["text", "url"]);
});
