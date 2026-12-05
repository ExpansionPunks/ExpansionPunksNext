// Prepares one treasury Safe multiSend (.context/findings/safe-inventory-2026-10-25.md steps b1, b3, b4):
//   b1  withdraw the Safe's BLURPOOL to ETH (no Blur login needed: withdraw burns and pays the caller)
//   b3  unstake the whole xXPUNK position from NFTX InventoryStaking (vault 255)
//   b4  random-redeem as many punks as the XPUNK covers, to the Safe
//   then sell the XPUNK left after redemption for ETH on SushiSwap (approve exact, swap to the Safe)
// Read-only: it sends nothing and signs nothing.
//
//   node scripts/release/prepare-b1-nftx-batch.mjs [rpc url]
//
// The batch is simulated inside the Safe through Safe 1.3.0's simulateAndRevert and the canonical
// SimulateTxAccessor, which runs the exact delegatecall the Safe will run, without signatures. A
// control batch that redeems one punk too many must fail, so a simulator that always says yes is
// caught. Writes release/safe-batches/b1-nftx-redeem-sell.json for the Transaction Builder; every
// signer compares the printed safeTxHash with the one their wallet shows.

import fs from "node:fs";
import path from "node:path";
import {
  concat, createPublicClient, decodeAbiParameters, encodeFunctionData, encodePacked, formatEther,
  getAddress, http, maxUint256, parseAbi, size, zeroAddress,
} from "viem";
import { mainnet } from "viem/chains";

const RPC = process.argv[2] || process.env.RPC_URL || "https://ethereum-rpc.publicnode.com";
const OUT = path.join("release", "safe-batches", "b1-nftx-redeem-sell.json");

const TREASURY = "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c";
const SAFE_SINGLETON_130 = "0xd9Db270c1B5E3Bd161E8c8503c55cEABeE709552";
const MULTISEND_CALL_ONLY = "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D";
const SIMULATE_TX_ACCESSOR = "0x59AD6735bCd8152B84860Cb256dD9e96b85F69Da";
const BLUR_POOL = "0x0000000000A39bb272e79075ade125fd351887Ac";
const INVENTORY_STAKING = "0x3E135c3E981fAe3383A5aE0d323860a34CfAB893";
const VAULT_ID = 255n;
const XPUNK = "0x1A84CB84603D045eFC7c09c03C4a179145094927";
const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const SUSHI_ROUTER = "0xd9e1cE17f2641f24aE83637ab66a2cca9C378B9F";
const SUSHI_PAIR = "0x76Bc37981Ff98A99D5187ACb47C2887CCd6A8fE2";
const LEGACY = "0x0d0167a823c6619d430b1a96ad85b888bcf97c37";
const ONE = 10n ** 18n;
// The leftover is worth about 0.001 ETH in a pool too thin to be worth sandwiching. A wide floor keeps
// a small pool move during signature collection from reverting the Blur and NFTX steps with it.
const MIN_OUT_PERCENT = 50n;

const ABI = parseAbi([
  "function nonce() view returns (uint256)",
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
  "function getTransactionHash(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, uint256 nonce) view returns (bytes32)",
  "function simulateAndRevert(address targetContract, bytes calldataPayload)",
  "function simulate(address to, uint256 value, bytes data, uint8 operation) returns (uint256 estimate, bool success, bytes returnData)",
  "function multiSend(bytes transactions) payable",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function withdraw(uint256 amount)",
  "function vaultXToken(uint256 vaultId) view returns (address)",
  "function randomRedeemFee() view returns (uint256)",
  "function enableRandomRedeem() view returns (bool)",
  "function totalHoldings() view returns (uint256)",
  "function redeem(uint256 amount, uint256[] specificIds) returns (uint256[])",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function token0() view returns (address)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)",
]);
const UNSTAKE_ABI = parseAbi(["function withdraw(uint256 vaultId, uint256 share)"]);

const client = createPublicClient({ chain: mainnet, transport: http(RPC) });
const read = (address, functionName, args = []) => client.readContract({ address, abi: ABI, functionName, args });
const encode = (functionName, args, abi = ABI) => encodeFunctionData({ abi, functionName, args });

function fail(message) {
  console.error(`REFUSED: ${message}`);
  process.exit(1);
}

const block = await client.getBlockNumber();
const singletonWord = await client.getStorageAt({ address: TREASURY, slot: "0x0" });
if (getAddress(`0x${singletonWord.slice(-40)}`) !== SAFE_SINGLETON_130) fail("treasury singleton is not Safe 1.3.0");
if ((await client.getCode({ address: SIMULATE_TX_ACCESSOR })) === undefined) fail("SimulateTxAccessor has no code");

const xToken = await read(INVENTORY_STAKING, "vaultXToken", [VAULT_ID]);
const [nonce, threshold, owners, blurBalance, blurSupply, blurPoolEth, xBalance, xSupply, xBase, xpunkHeld, fee, randomOn, holdings, token0, reserves, punksBefore] = await Promise.all([
  read(TREASURY, "nonce"),
  read(TREASURY, "getThreshold"),
  read(TREASURY, "getOwners"),
  read(BLUR_POOL, "balanceOf", [TREASURY]),
  read(BLUR_POOL, "totalSupply"),
  client.getBalance({ address: BLUR_POOL }),
  read(xToken, "balanceOf", [TREASURY]),
  read(xToken, "totalSupply"),
  read(XPUNK, "balanceOf", [xToken]),
  read(XPUNK, "balanceOf", [TREASURY]),
  read(XPUNK, "randomRedeemFee"),
  read(XPUNK, "enableRandomRedeem"),
  read(XPUNK, "totalHoldings"),
  read(SUSHI_PAIR, "token0"),
  read(SUSHI_PAIR, "getReserves"),
  read(LEGACY, "balanceOf", [TREASURY]),
]);

if (blurBalance === 0n) fail("the Safe holds no BLURPOOL; b1 has already run");
if (blurPoolEth < blurSupply) fail("Blur Pool is not 1:1 backed");
if (xBalance === 0n) fail("the Safe holds no xXPUNK; b3 has already run");
if (!randomOn) fail("random redeem is disabled on vault 255");
if (getAddress(token0) !== getAddress(XPUNK)) fail("unexpected Sushi pair token order");

// InventoryStaking burns xTokens for share * vault balance / xToken supply, rounded down.
const unstaked = (xBalance * xBase) / xSupply;
const xpunkTotal = xpunkHeld + unstaked;
const perPunk = ONE + fee;
const count = xpunkTotal / perPunk;
if (count === 0n || count > holdings) fail(`cannot redeem ${count} punks from a vault holding ${holdings}`);
const leftover = xpunkTotal - count * perPunk;

const [reserveXpunk, reserveWeth] = reserves;
const quote = (leftover * 997n * reserveWeth) / (reserveXpunk * 1000n + leftover * 997n);
const minOut = (quote * MIN_OUT_PERCENT) / 100n;

function build(redeemCount) {
  const calls = [
    { id: "b1", to: BLUR_POOL, data: encode("withdraw", [blurBalance]), label: `withdraw ${formatEther(blurBalance)} BLURPOOL to ETH` },
    { id: "b3", to: INVENTORY_STAKING, data: encode("withdraw", [VAULT_ID, xBalance], UNSTAKE_ABI), label: `unstake ${formatEther(xBalance)} xXPUNK -> ${formatEther(unstaked)} XPUNK` },
    { id: "b4", to: XPUNK, data: encode("redeem", [redeemCount, []]), label: `random-redeem ${redeemCount} punks to the Safe` },
  ];
  if (leftover > 0n) {
    calls.push(
      { id: "sell", to: XPUNK, data: encode("approve", [SUSHI_ROUTER, leftover]), label: `approve ${formatEther(leftover)} XPUNK to the SushiSwap router` },
      { id: "sell", to: SUSHI_ROUTER, data: encode("swapExactTokensForETH", [leftover, minOut, [XPUNK, WETH], TREASURY, maxUint256]), label: `sell ${formatEther(leftover)} XPUNK for at least ${formatEther(minOut)} ETH` },
    );
  }
  const packed = concat(calls.map(({ to, data }) => encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, to, 0n, BigInt(size(data)), data])));
  return { calls, data: encode("multiSend", [packed]) };
}

function revertData(error) {
  for (let e = error; e; e = e.cause) {
    if (typeof e.data === "string" && e.data.startsWith("0x")) return e.data;
    if (typeof e.data?.data === "string") return e.data.data;
  }
  throw error;
}

// simulateAndRevert always reverts with (bool delegatecallOk, uint256 length, bytes accessorReturn).
async function simulateInSafe(multiSendData) {
  const payload = encode("simulate", [MULTISEND_CALL_ONLY, 0n, multiSendData, 1]);
  const data = encode("simulateAndRevert", [SIMULATE_TX_ACCESSOR, payload]);
  let raw;
  try {
    await client.request({ method: "eth_call", params: [{ to: TREASURY, data }, `0x${block.toString(16)}`] });
    fail("simulateAndRevert returned instead of reverting");
  } catch (error) {
    raw = revertData(error);
  }
  const delegatecallOk = BigInt(raw.slice(0, 66)) === 1n;
  const accessorReturn = `0x${raw.slice(130)}`;
  if (!delegatecallOk || size(accessorReturn) < 96) fail("the simulator did not run");
  const [estimate, success] = decodeAbiParameters([{ type: "uint256" }, { type: "bool" }, { type: "bytes" }], accessorReturn);
  return { estimate, success };
}

const batch = build(count);
const result = await simulateInSafe(batch.data);
if (!result.success) fail("the batch reverts inside the Safe");
const control = await simulateInSafe(build(count + 1n).data);
if (control.success) fail(`control batch redeeming ${count + 1n} punks did not revert, so the simulation proves nothing`);

const safeTxHash = await read(TREASURY, "getTransactionHash", [MULTISEND_CALL_ONLY, 0n, batch.data, 1, 0n, 0n, 0n, zeroAddress, zeroAddress, nonce]);

const file = {
  version: "1.0",
  chainId: "1",
  createdAt: Date.now(),
  meta: {
    name: "b1 + NFTX: Blur ETH, unstake, redeem, sell leftover",
    description: `${batch.calls.map((c) => c.label).join("; ")}. .context/findings/safe-inventory-2026-10-25.md b1, b3, b4.`,
    createdFromSafeAddress: TREASURY,
  },
  transactions: batch.calls.map(({ to, data }) => ({ to, value: "0", data, contractMethod: null, contractInputsValues: null })),
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`, "utf8");

console.log(`Block ${block}. Safe 1.3.0, ${threshold}-of-${owners.length}, nonce ${nonce}.`);
for (const call of batch.calls) console.log(`${call.id.padEnd(4)}  ${call.to}  ${call.label}`);
console.log("");
console.log(`Expected after execution: ${punksBefore + count} xPunks in the Safe (${punksBefore} now), XPUNK 0,`);
console.log(`ETH up by about ${formatEther(blurBalance + quote)} (${formatEther(blurBalance)} Blur + ${formatEther(quote)} quoted sale).`);
console.log(`Simulated inside the Safe: succeeds, ${result.estimate} gas. Control (${count + 1n} punks) reverts as it should.`);
console.log(`Wrote ${OUT}.`);
console.log("");
console.log(`Expected Safe transaction at nonce ${nonce}:`);
console.log(`  to         ${MULTISEND_CALL_ONLY} (MultiSendCallOnly 1.3.0)`);
console.log("  operation  1 (delegatecall), value 0, safeTxGas 0, baseGas 0, gasPrice 0");
console.log(`  safeTxHash ${safeTxHash}`);
console.log("");
console.log("If another transaction executes first, the nonce moves and so does the hash: rerun this.");
