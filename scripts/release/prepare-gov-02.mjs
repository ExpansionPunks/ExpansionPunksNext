// Prepares GOV-02 (docs/public/transaction-checklist.md) for the treasury Safe: remove the three
// Allowance Module delegates, then disable the module. Read-only: it sends nothing and signs nothing.
//
//   node scripts/release/prepare-gov-02.mjs [rpc url]
//
// It checks the live Safe state, simulates each call as the Safe with eth_call, and writes a
// Transaction Builder file to release/safe-batches/gov-02-allowance-module.json. Import that file
// in Safe{Wallet} (Apps > Transaction Builder > drag the file in) instead of typing the calls.
// Every signer compares the printed safeTxHash with the one their wallet shows.

import fs from "node:fs";
import path from "node:path";
import { concat, createPublicClient, encodeFunctionData, encodePacked, getAddress, http, parseAbi, size, zeroAddress } from "viem";
import { mainnet } from "viem/chains";

const RPC = process.argv[2] || process.env.RPC_URL || "https://ethereum-rpc.publicnode.com";
const OUT = path.join("release", "safe-batches", "gov-02-allowance-module.json");

const TREASURY = "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c";
const SAFE_SINGLETON_130 = "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552";
const ALLOWANCE_MODULE = "0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134";
const ALLOWANCE_DELEGATES = [
  "0xFd96bC289b6E74A8B496d09b4C3c8fD3A76ee2e4",
  "0xc9B6dE4810585ee3f4280A38365A306F8E8957A6",
  "0xf815F301D2cA77FEDbdd424DfBCa55B07f424690",
];
// MultiSendCallOnly 1.3.0, the contract Safe{Wallet} batches through for a 1.3.0 Safe.
const MULTISEND_CALL_ONLY = "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D";
const SENTINEL = "0x0000000000000000000000000000000000000001";

const ABI = parseAbi([
  "function nonce() view returns (uint256)",
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
  "function getModulesPaginated(address start, uint256 pageSize) view returns (address[] array, address next)",
  "function disableModule(address prevModule, address module)",
  "function getTransactionHash(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, uint256 nonce) view returns (bytes32)",
  "function multiSend(bytes transactions) payable",
  "function removeDelegate(address delegate, bool removeAllowances)",
  "function getDelegates(address safe, uint48 start, uint8 pageSize) view returns (address[] results, uint48 next)",
]);

const client = createPublicClient({ chain: mainnet, transport: http(RPC) });
const read = (address, functionName, args = []) => client.readContract({ address, abi: ABI, functionName, args });

function fail(message) {
  console.error(`REFUSED: ${message}`);
  process.exit(1);
}

const block = await client.getBlockNumber();
const singletonWord = await client.getStorageAt({ address: TREASURY, slot: "0x0" });
const singleton = getAddress(`0x${singletonWord.slice(-40)}`);
if (singleton !== SAFE_SINGLETON_130) fail(`treasury singleton is ${singleton}, expected Safe 1.3.0`);

const [nonce, threshold, owners, [modules], [delegates]] = await Promise.all([
  read(TREASURY, "nonce"),
  read(TREASURY, "getThreshold"),
  read(TREASURY, "getOwners"),
  read(TREASURY, "getModulesPaginated", [SENTINEL, 10n]),
  read(ALLOWANCE_MODULE, "getDelegates", [TREASURY, 0, 10]),
]);

if (modules.length === 0) fail("the Safe has no module enabled; GOV-02 has already run");
if (modules.length !== 1 || getAddress(modules[0]) !== ALLOWANCE_MODULE) fail(`unexpected modules: ${modules.join(", ")}`);
const live = delegates.map((d) => getAddress(d)).sort();
const expected = ALLOWANCE_DELEGATES.map((d) => getAddress(d)).sort();
if (live.join() !== expected.join()) fail(`delegates changed since the inventory: ${live.join(", ")}`);

const calls = [
  ...ALLOWANCE_DELEGATES.map((d) => ({ to: ALLOWANCE_MODULE, data: encodeFunctionData({ abi: ABI, functionName: "removeDelegate", args: [d, true] }) })),
  { to: TREASURY, data: encodeFunctionData({ abi: ABI, functionName: "disableModule", args: [SENTINEL, ALLOWANCE_MODULE] }) },
];

// Each call simulated on its own as the Safe. The calls touch disjoint state, so order only
// matters for readability; the fork rehearsal (step 3.8) ran them as one batch.
for (const call of calls) {
  try {
    await client.call({ account: TREASURY, to: call.to, data: call.data, blockNumber: block });
  } catch (error) {
    fail(`simulation reverted for a call to ${call.to}: ${error.shortMessage ?? error.message}`);
  }
}

const packed = concat(calls.map(({ to, data }) => encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, to, 0n, BigInt(size(data)), data])));
const multiSendData = encodeFunctionData({ abi: ABI, functionName: "multiSend", args: [packed] });
const safeTxHash = await read(TREASURY, "getTransactionHash", [MULTISEND_CALL_ONLY, 0n, multiSendData, 1, 0n, 0n, 0n, zeroAddress, zeroAddress, nonce]);

const batch = {
  version: "1.0",
  chainId: "1",
  createdAt: Date.now(),
  meta: {
    name: "GOV-02: remove the Allowance Module",
    description: "Remove the three Allowance Module delegates with their allowances, then disable the module. docs/public/transaction-checklist.md GOV-02.",
    createdFromSafeAddress: TREASURY,
  },
  transactions: calls.map(({ to, data }) => ({ to, value: "0", data, contractMethod: null, contractInputsValues: null })),
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(batch, null, 2)}\n`, "utf8");

console.log(`Block ${block}. Safe 1.3.0, ${threshold}-of-${owners.length}, nonce ${nonce}.`);
console.log(`Module ${ALLOWANCE_MODULE} enabled; delegates ${live.join(", ")}.`);
console.log("All four calls simulate as the Safe without reverting.");
console.log(`Wrote ${OUT}.`);
console.log("");
console.log(`Expected Safe transaction at nonce ${nonce}:`);
console.log(`  to         ${MULTISEND_CALL_ONLY} (MultiSendCallOnly 1.3.0)`);
console.log("  operation  1 (delegatecall), value 0, safeTxGas 0, baseGas 0, gasPrice 0");
console.log(`  data       ${multiSendData}`);
console.log(`  safeTxHash ${safeTxHash}`);
console.log("");
console.log("If another transaction executes first, the nonce moves and so does the hash: rerun this.");
