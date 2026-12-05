// Deploy canonical Multicall3 onto a LOCAL anvil. Local dry-run only.
//
// Why: wagmi/viem batch every read through Multicall3 at the canonical address
// 0xcA11bde05977b3631167028862bE2a173976CA11. Real networks (incl. Sepolia) always
// have it deployed there, but a bare `anvil` does not — so every frontend read hits
// an empty address and fails with viem `Cannot decode zero data ("0x")`, the
// migration approval check never resolves, and the Migrate button stays locked.
//
// This fetches the canonical runtime bytecode from a public chain that has it and
// injects it locally via the `anvil_setCode` cheat RPC. Idempotent: no-op if already
// present. Never run against a real network (anvil_setCode is anvil-only).
//
// Usage (after `anvil --chain-id 11155111` is up):
//   node scripts/testnet/deploy-multicall3.mjs
// Env overrides:
//   RPC_URL                 local anvil RPC   (default http://127.0.0.1:8545)
//   MULTICALL3_SOURCE_RPC   public source RPC (default public Sepolia)

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const RPC = process.env.RPC_URL || "http://127.0.0.1:8545";
const SOURCE_RPC =
  process.env.MULTICALL3_SOURCE_RPC || "https://ethereum-sepolia-rpc.publicnode.com";

async function rpc(url, method, params) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method} @ ${url}: ${JSON.stringify(json.error)}`);
  return json.result;
}

const existing = await rpc(RPC, "eth_getCode", [MULTICALL3, "latest"]);
if (existing && existing !== "0x") {
  console.log(
    `Multicall3 already present at ${MULTICALL3} on ${RPC} ` +
      `(${(existing.length - 2) / 2} bytes) — skipping.`,
  );
  process.exit(0);
}

console.log(`Fetching canonical Multicall3 bytecode from ${SOURCE_RPC} ...`);
const code = await rpc(SOURCE_RPC, "eth_getCode", [MULTICALL3, "latest"]);
if (!code || code === "0x") {
  throw new Error(
    `Source RPC ${SOURCE_RPC} has no Multicall3 code; set MULTICALL3_SOURCE_RPC ` +
      `to a chain that does.`,
  );
}

await rpc(RPC, "anvil_setCode", [MULTICALL3, code]);
const after = await rpc(RPC, "eth_getCode", [MULTICALL3, "latest"]);
if (!after || after === "0x") {
  throw new Error(
    `anvil_setCode did not stick — is RPC_URL (${RPC}) pointing at a local anvil?`,
  );
}
console.log(`Deployed Multicall3 to ${MULTICALL3} on ${RPC} (${(after.length - 2) / 2} bytes).`);
