import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicClient } from "viem";
import { mainnet } from "viem/chains";
import { MAINNET_FALLBACK_RPCS, mainnetRpcUrls, mainnetTransport } from "./rpc-transport.ts";

test("the configured RPC is tried first, then the public fallbacks", () => {
  assert.deepEqual(mainnetRpcUrls("https://rpc.example/key"), ["https://rpc.example/key", ...MAINNET_FALLBACK_RPCS]);
  assert.deepEqual(mainnetRpcUrls(undefined), []);
});

test("fallbacks are HTTPS", () => {
  for (const url of MAINNET_FALLBACK_RPCS) assert.equal(new URL(url).protocol, "https:");
});

test("a failing configured RPC falls through to the next endpoint", async () => {
  const seen: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    if (url.startsWith("https://down.example")) return new Response("rate limited", { status: 429 });
    const { id } = JSON.parse(String(init?.body));
    return Response.json({ jsonrpc: "2.0", id, result: "0x10" });
  }) as typeof fetch;
  try {
    const client = createPublicClient({ chain: mainnet, transport: mainnetTransport("https://down.example/key") });
    assert.equal(await client.getBlockNumber({ cacheTime: 0 }), BigInt(16));
    assert.equal(seen[0], "https://down.example/key");
    assert.equal(new URL(seen.at(-1) ?? "").origin, new URL(MAINNET_FALLBACK_RPCS[0]).origin);
  } finally {
    globalThis.fetch = original;
  }
});
