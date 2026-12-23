// Full-lifecycle rehearsal of the mainnet release against a local anvil mainnet fork.
// Started by scripts/release/rehearse-mainnet-fork.sh, which owns the anvil process.
//
//   node scripts/release/rehearse-lifecycle.mjs <anvil rpc> <fork block> <output dir>
//
// Every transaction goes to the local anvil only. Real holders, the treasury Safe and
// its owners are impersonated; the stand-in sweep Safe is signed with anvil dev keys.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  concat,
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeErrorResult,
  decodeEventLog,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  formatEther,
  getAddress,
  http,
  keccak256,
  pad,
  parseAbi,
  size,
  toHex,
  zeroAddress,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { loadRehearsalInputs, requireSettledTreasury, sweepOwners } from "./rehearsal-inputs.mjs";

const [RPC, FORK_BLOCK, OUT] = process.argv.slice(2);
if (!RPC || !FORK_BLOCK || !OUT) throw new Error("usage: rehearse-lifecycle.mjs <rpc> <block> <outdir>");
if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(RPC)) throw new Error("rehearsal requires a local Anvil RPC");

const DEPLOYER = "0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6";
const TREASURY = "0x6Df748fD1d9154FFAEa6F2F59d369cCaCc1c9F2c";
const LEGACY = "0x0D0167A823C6619D430B1a96aD85B888bcF97C37";
const CREATE2_FACTORY = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
const ALLOWANCE_MODULE = "0xCFbFaC74C26F8647cBDb8c5caf80BB5b32E43134";
const ALLOWANCE_DELEGATES = [
  "0xFd96bC289b6E74A8B496d09b4C3c8fD3A76ee2e4",
  "0xc9B6dE4810585ee3f4280A38365A306F8E8957A6",
  "0xf815F301D2cA77FEDbdd424DfBCa55B07f424690",
];
const MULTISEND_CALL_ONLY = "0x40A2aCCbd92BCA938b02010E17A5b8929b49130D";
const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const COW_RELAYER = "0xc92e8bdf79f0507f65a392b0ab4667716bfe0110";
const SAFE_FACTORY_141 = "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67";
const SAFE_SINGLETON_141 = "0x41675C099F32341bf84BFc5382aF534df5C7461a";
const SAFE_FALLBACK_141 = "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99";
const SENTINEL = "0x0000000000000000000000000000000000000001";
const DEAD = "0x000000000000000000000000000000000000dEaD";
const SAFE_HOLDER = getAddress("0xbc014fba270583d2f06c79186afef07c989889fd");
const NFTX_VAULT = getAddress("0x1a84cb84603d045efc7c09c03c4a179145094927");
const ANVIL_KEY0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const MNEMONIC = "test test test test test test test test test test test junk";
const DAY = 86_400n;

const release = loadRehearsalInputs();
const PARTICIPATION_TOTAL = BigInt(release.inputs.participationTotalWei);
const FUNDING_TARGET = BigInt(release.inputs.fundingTargetWei);
const INPUTS = path.join(OUT, "mainnet-inputs.json");
const TREE_PATH = path.join(OUT, "merkle.json");

const transport = http(RPC, { timeout: 600_000 });
const pub = createPublicClient({ chain: mainnet, transport });
const wallet = createWalletClient({ chain: mainnet, transport });
const anvil = createTestClient({ chain: mainnet, mode: "anvil", transport });

const artifact = (file, name) => JSON.parse(fs.readFileSync(`out/${file}/${name}.json`, "utf8"));
const DIST_ABI = artifact("RewardsDistributor.sol", "RewardsDistributor").abi;
const TOKEN_ABI = artifact("ExpansionPunksOnchainV2.sol", "ExpansionPunksOnchainV2").abi;
const WALLET_ART = artifact("RejectingWallet.sol", "RejectingWallet");
const CLONE_ART = artifact("SeededTokenClone.t.sol", "SeededTokenCloneFactory");
const SAFE_ABI = parseAbi([
  "function nonce() view returns (uint256)",
  "function getOwners() view returns (address[])",
  "function getThreshold() view returns (uint256)",
  "function VERSION() view returns (string)",
  "function getModulesPaginated(address start, uint256 pageSize) view returns (address[] array, address next)",
  "function approveHash(bytes32 hashToApprove)",
  "function disableModule(address prevModule, address module)",
  "function setup(address[] owners, uint256 threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver)",
  "function getTransactionHash(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, uint256 nonce) view returns (bytes32)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)",
  "function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) returns (address proxy)",
  "function multiSend(bytes transactions) payable",
  "function removeDelegate(address delegate, bool removeAllowances)",
  "function getDelegates(address safe, uint48 start, uint8 pageSize) view returns (address[] results, uint48 next)",
]);
const LEGACY_ABI = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function numTokens() view returns (uint256)",
  "function getReservedLeft() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenOfOwnerByIndex(address, uint256) view returns (uint256)",
  "function setApprovalForAll(address, bool)",
  "function transferFrom(address, address, uint256)",
  "function vaultId() view returns (uint256)",
  "function withdraw(uint256)",
]);
const ERRORS_ABI = [...DIST_ABI, ...TOKEN_ABI].filter((x) => x.type === "error");

// ---------------------------------------------------------------------------
// Step registry
// ---------------------------------------------------------------------------

const steps = [];
let cur;
class Abort extends Error {}

async function step(id, name, fn, { critical = false } = {}) {
  cur = { id, name, status: "PASS", gas: [], notes: [] };
  const t0 = Date.now();
  try {
    await fn();
  } catch (e) {
    cur.status = "FAIL";
    cur.notes.push(`ERROR: ${String(e?.shortMessage ?? e?.message ?? e).split("\n")[0]}`);
  }
  cur.seconds = Math.round((Date.now() - t0) / 1000);
  steps.push(cur);
  const gas = cur.gas.length ? `  gas: ${cur.gas.map((g) => `${g.label}=${g.gas}`).join(", ")}` : "";
  console.log(`[${cur.status}] ${id} ${name}${gas}`);
  for (const n of cur.notes) console.log(`        ${n}`);
  if (cur.status === "FAIL" && critical) throw new Abort(`critical step ${id} failed`);
}

const note = (s) => cur.notes.push(s);
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function eq(actual, expected, message) {
  if (typeof actual === "string" && typeof expected === "string") {
    if (actual.toLowerCase() === expected.toLowerCase()) return;
  } else if (actual === expected) return;
  throw new Error(`${message}: got ${actual}, expected ${expected}`);
}
const eth = (wei) => `${formatEther(wei)} ETH`;

// ---------------------------------------------------------------------------
// Chain helpers
// ---------------------------------------------------------------------------

const enc = (abi, functionName, args = []) => encodeFunctionData({ abi, functionName, args });
const rd = (address, abi, functionName, args = []) => pub.readContract({ address, abi, functionName, args });
const balance = (address) => pub.getBalance({ address });
const label = (name) => getAddress(`0x${keccak256(toHex(`xpunks-rehearsal/${name}`)).slice(26)}`);

async function fund(address, minimum = 10n ** 17n) {
  const b = await balance(address);
  if (b < minimum) await anvil.setBalance({ address, value: minimum + 10n ** 18n });
}

async function tx(from, to, data, { value = 0n, gas, tag, expectRevert = false, record = true } = {}) {
  const hash = await wallet.sendTransaction({ account: from, to, data, value, gas });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (expectRevert) check(receipt.status === "reverted", `${tag}: expected a revert, the transaction succeeded`);
  else check(receipt.status === "success", `${tag}: transaction reverted`);
  if (record && tag) cur.gas.push({ label: tag, gas: receipt.gasUsed });
  receipt.fee = receipt.gasUsed * receipt.effectiveGasPrice;
  return receipt;
}

function revertData(e) {
  for (let x = e; x; x = x.cause) {
    if (typeof x.data === "string" && x.data.startsWith("0x")) return x.data;
    if (typeof x.data?.data === "string") return x.data.data;
  }
  return undefined;
}

function errorName(data) {
  if (!data || data === "0x") return "(empty revert)";
  try {
    const r = decodeErrorResult({ abi: ERRORS_ABI, data });
    return r.errorName === "Error" ? r.args[0] : r.errorName;
  } catch {
    return data.slice(0, 10);
  }
}

/** eth_call; returns null on success or the decoded revert reason. */
async function callRevert(from, to, data, value = 0n) {
  try {
    await pub.request({ method: "eth_call", params: [{ from, to, data, value: toHex(value) }, "latest"] });
    return null;
  } catch (e) {
    const data = revertData(e);
    const message = String(e?.details ?? e?.shortMessage ?? e?.message ?? e);
    if (data === undefined && !/revert/i.test(message)) return `(not a revert: ${message.split("\n")[0]})`;
    return errorName(data);
  }
}

/** The reason via eth_call, then the same call mined as a real reverted transaction. */
async function expectRevert(from, to, data, reason, tag, { value = 0n } = {}) {
  await fund(from, value + 10n ** 17n);
  eq(await callRevert(from, to, data, value), reason, `${tag}: revert reason`);
  await tx(from, to, data, { value, gas: 3_000_000n, tag, expectRevert: true });
}

const sortAddrs = (xs) => [...xs].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
const ZERO32 = pad("0x00", { size: 32 });

/** A Safe transaction approved on-chain (approveHash) by impersonated owners. */
async function safeExecApproved(safe, signers, { to, value = 0n, data = "0x", operation = 0 }, opts = {}) {
  const nonce = await rd(safe, SAFE_ABI, "nonce");
  const hash = await rd(safe, SAFE_ABI, "getTransactionHash", [to, value, data, operation, 0n, 0n, 0n, zeroAddress, zeroAddress, nonce]);
  const sorted = sortAddrs(signers);
  for (const s of sorted) {
    await fund(s);
    await tx(s, safe, enc(SAFE_ABI, "approveHash", [hash]), { record: false });
  }
  const signatures = concat(sorted.map((s) => concat([pad(s, { size: 32 }), ZERO32, "0x01"])));
  const receipt = await tx(
    sorted[0],
    safe,
    enc(SAFE_ABI, "execTransaction", [to, value, data, operation, 0n, 0n, 0n, zeroAddress, zeroAddress, signatures]),
    { tag: opts.tag, expectRevert: opts.expectRevert, gas: opts.expectRevert ? 3_000_000n : undefined },
  );
  return { hash, nonce, receipt };
}

/** A Safe transaction carrying real ECDSA signatures from dev-key owners. */
async function safeExecSigned(safe, accounts, { to, value = 0n, data = "0x" }, opts = {}) {
  const nonce = await rd(safe, SAFE_ABI, "nonce");
  const hash = await rd(safe, SAFE_ABI, "getTransactionHash", [to, value, data, 0, 0n, 0n, 0n, zeroAddress, zeroAddress, nonce]);
  const sorted = [...accounts].sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1));
  const signatures = concat(await Promise.all(sorted.map((a) => a.sign({ hash }))));
  const executor = label("sweep-safe-executor");
  await fund(executor);
  return tx(
    executor,
    safe,
    enc(SAFE_ABI, "execTransaction", [to, value, data, 0, 0n, 0n, 0n, zeroAddress, zeroAddress, signatures]),
    { tag: opts.tag, expectRevert: opts.expectRevert, gas: opts.expectRevert ? 3_000_000n : undefined },
  );
}

function forge(args, log) {
  const r = spawnSync("forge", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  fs.writeFileSync(path.join(OUT, log), out);
  return { ok: r.status === 0, out };
}

const lineAfter = (out, marker) => {
  const lines = out.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim().startsWith(marker));
  return i < 0 ? undefined : lines[i + 1].trim();
};

function eventsOf(receipt, abi, address) {
  const decoded = [];
  for (const log of receipt.logs) {
    if (address && log.address.toLowerCase() !== address.toLowerCase()) continue;
    try {
      decoded.push(decodeEventLog({ abi, data: log.data, topics: log.topics }));
    } catch {}
  }
  return decoded;
}

async function warpTo(timestamp) {
  await anvil.setNextBlockTimestamp({ timestamp });
  await anvil.mine({ blocks: 1 });
}

// ---------------------------------------------------------------------------
// Rehearsal state
// ---------------------------------------------------------------------------

const S = {
  tree: release.tree,
  standInSweepSafe: release.standIn,
  sweepOwners: [1, 2, 3].map((i) => mnemonicToAccount(MNEMONIC, { addressIndex: i })),
  attacker: label("attacker"),
  outsider: label("outsider"),
  walletOwner: label("rejecting-wallet-owner"),
  redirect: label("participation-redirect"),
  pendingDest: label("pending-destination"),
  vaultDest: label("vault-pending-destination"),
  sweepPayout: label("sweep-safe-payout"),
  parts: {},
  migrated: [],
};
const leafOf = (address) => S.tree.leaves.find((l) => l.address.toLowerCase() === address.toLowerCase());

async function run() {
  // ------------------------------------------------------------------ 1
  await step("1.1", "Fork pre-flight: chain, legacy supply, factory, treasury Safe", async () => {
    check(/anvil/i.test(await pub.request({ method: "web3_clientVersion" })), "local node must be Anvil");
    eq(await pub.getChainId(), 1, "chain id");
    S.forkBlock = await pub.getBlock({ blockNumber: BigInt(FORK_BLOCK) });
    eq(await rd(LEGACY, LEGACY_ABI, "totalSupply"), 10_000n, "legacy totalSupply");
    eq(await rd(LEGACY, LEGACY_ABI, "numTokens"), 10_000n, "legacy numTokens");
    eq(await rd(LEGACY, LEGACY_ABI, "getReservedLeft"), 0n, "legacy reserves left");
    eq(keccak256(await pub.getCode({ address: CREATE2_FACTORY })), "0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989", "CREATE2 factory codehash");
    S.treasuryOwners = await rd(TREASURY, SAFE_ABI, "getOwners");
    eq(S.treasuryOwners.length, 10, "treasury owner count");
    eq(await rd(TREASURY, SAFE_ABI, "getThreshold"), 3n, "treasury threshold");
    S.treasurySigners = sortAddrs(S.treasuryOwners).slice(0, 3);
    const [modules] = await rd(TREASURY, SAFE_ABI, "getModulesPaginated", [SENTINEL, 10n]);
    S.moduleEnabled = modules.length !== 0;
    if (!release.standIn) {
      const allowance = await rd(USDC, parseAbi(["function allowance(address,address) view returns (uint256)"]), "allowance", [TREASURY, COW_RELAYER]);
      const usdc = await rd(USDC, LEGACY_ABI, "balanceOf", [TREASURY]);
      requireSettledTreasury({ moduleEnabled: S.moduleEnabled, allowance, usdc, balance: await balance(TREASURY) }, FUNDING_TARGET);
      note(`GOV-02 checked; USDC ${usdc}, CoW allowance ${allowance === 0n ? "revoked" : "live but nothing to move"}; treasury has enough native ETH`);
    }
    if (S.moduleEnabled) {
      eq(modules.length, 1, "treasury module count before cleanup");
      eq(modules[0], ALLOWANCE_MODULE, "treasury module");
    }
    S.deployerNonce0 = await pub.getTransactionCount({ address: DEPLOYER });
    const weth = await rd(WETH, LEGACY_ABI, "balanceOf", [TREASURY]);
    note(`block ${S.forkBlock.number} (${new Date(Number(S.forkBlock.timestamp) * 1000).toISOString()}), treasury nonce ${await rd(TREASURY, SAFE_ABI, "nonce")}, ETH ${eth(await balance(TREASURY))}, WETH ${eth(weth)}`);
    note(`deployer nonce ${S.deployerNonce0}, balance ${eth(await balance(DEPLOYER))}; Allowance Module ${S.moduleEnabled ? "enabled" : "already removed"}`);
    note(`inputs ${release.file}, tree ${release.treePath}, ${release.standIn ? "LOCAL STAND-IN sweep Safe" : "configured sweep Safe"}`);
  }, { critical: true });

  await step("1.2", "Select real legacy holders, live at the fork block", async () => {
    const leaves = [...S.tree.leaves].sort((a, b) => (BigInt(b.amountWei) > BigInt(a.amountWei) ? 1 : BigInt(b.amountWei) < BigInt(a.amountWei) ? -1 : a.address < b.address ? -1 : 1));
    const singles = [];
    for (let i = 0; i < leaves.length && !(S.multi && singles.length >= 2 && S.idle); i += 25) {
      const chunk = leaves.slice(i, i + 25);
      const info = await Promise.all(chunk.map(async (l) => ({
        address: getAddress(l.address),
        bal: await rd(LEGACY, LEGACY_ABI, "balanceOf", [l.address]),
        code: await pub.getCode({ address: l.address }),
      })));
      for (const h of info) {
        if (h.code && h.code !== "0x") continue;
        if (h.bal === 0n && !S.idle) S.idle = h.address;
        if (h.bal === 1n && singles.length < 2) singles.push(h.address);
        if (h.bal >= 26n && !S.multi) S.multi = h.address;
      }
    }
    check(S.multi && singles.length === 2 && S.idle, "could not find the holder set in the tree");
    [S.single, S.late] = singles;
    S.singleId = await rd(LEGACY, LEGACY_ABI, "tokenOfOwnerByIndex", [S.single, 0n]);
    S.lateId = await rd(LEGACY, LEGACY_ABI, "tokenOfOwnerByIndex", [S.late, 0n]);
    S.multiIds = [];
    for (let i = 0n; i < 26n; i++) S.multiIds.push(await rd(LEGACY, LEGACY_ABI, "tokenOfOwnerByIndex", [S.multi, i]));

    eq(await rd(SAFE_HOLDER, SAFE_ABI, "VERSION"), "1.3.0", "Safe holder version");
    S.safeHolderOwners = await rd(SAFE_HOLDER, SAFE_ABI, "getOwners");
    S.safeHolderThreshold = await rd(SAFE_HOLDER, SAFE_ABI, "getThreshold");
    const safeBal = await rd(LEGACY, LEGACY_ABI, "balanceOf", [SAFE_HOLDER]);
    check(safeBal >= 1n, "Safe holder holds no legacy punk");
    S.safeIds = [];
    for (let i = 0n; i < safeBal; i++) S.safeIds.push(await rd(LEGACY, LEGACY_ABI, "tokenOfOwnerByIndex", [SAFE_HOLDER, i]));
    eq(await rd(NFTX_VAULT, LEGACY_ABI, "vaultId"), 255n, "NFTX vault id");
    S.vaultId = await rd(LEGACY, LEGACY_ABI, "tokenOfOwnerByIndex", [NFTX_VAULT, 0n]);

    note(`single EOA ${S.single} id ${S.singleId}; multi EOA ${S.multi} (26 ids from ${S.multiIds[0]}); late EOA ${S.late} id ${S.lateId}; tree wallet with no punk ${S.idle}`);
    note(`Safe 1.3.0 holder ${SAFE_HOLDER} (${S.safeHolderThreshold}-of-${S.safeHolderOwners.length}) ids ${S.safeIds.join(",")}; NFTX vault 255 ${NFTX_VAULT} id ${S.vaultId}`);
  }, { critical: true });

  await step("1.3", release.standIn ? "Stand-in 2-of-3 sweep Safe (Safe 1.4.1)" : "Sweep Safe named by the release inputs", async () => {
    if (!release.standIn) {
      S.sweepSafe = getAddress(release.inputs.sweepSafe.address);
      S.sweepOwnerAddrs = sweepOwners(release.inputs.sweepSafe.owners);
      check((await pub.getCode({ address: S.sweepSafe })) !== undefined, "sweep Safe has no code at the fork block; raise REHEARSAL_BLOCK");
      eq(await rd(S.sweepSafe, SAFE_ABI, "getThreshold"), 2n, "sweep Safe threshold");
      eq(sortAddrs(await rd(S.sweepSafe, SAFE_ABI, "getOwners")).join(), sortAddrs(S.sweepOwnerAddrs).join(), "sweep Safe owners");
      note(`sweep Safe ${S.sweepSafe} ${await rd(S.sweepSafe, SAFE_ABI, "VERSION")}; owners act by approveHash, impersonated`);
      return;
    }
    S.sweepOwnerAddrs = S.sweepOwners.map((a) => a.address);
    const owners = S.sweepOwners.map((a) => a.address);
    const setup = enc(SAFE_ABI, "setup", [owners, 2n, zeroAddress, "0x", SAFE_FALLBACK_141, zeroAddress, 0n, zeroAddress]);
    const data = enc(SAFE_ABI, "createProxyWithNonce", [SAFE_SINGLETON_141, setup, 0n]);
    const creator = label("sweep-safe-creator");
    await fund(creator);
    const { result } = await pub.simulateContract({ account: creator, address: SAFE_FACTORY_141, abi: SAFE_ABI, functionName: "createProxyWithNonce", args: [SAFE_SINGLETON_141, setup, 0n] });
    await tx(creator, SAFE_FACTORY_141, data, { tag: "createProxyWithNonce" });
    S.sweepSafe = result;
    eq(await rd(S.sweepSafe, SAFE_ABI, "VERSION"), "1.4.1", "sweep Safe version");
    eq(await rd(S.sweepSafe, SAFE_ABI, "getThreshold"), 2n, "sweep Safe threshold");
    eq(sortAddrs(await rd(S.sweepSafe, SAFE_ABI, "getOwners")).join(), sortAddrs(owners).join(), "sweep Safe owners");
    note(`sweep Safe ${S.sweepSafe}, owners = anvil dev keys 1-3`);
  }, { critical: true });

  // ------------------------------------------------------------------ 2
  await step("2.1", "Record the published participation tree", async () => {
    fs.copyFileSync(release.treePath, TREE_PATH);
    note(`root ${S.tree.root}, ${S.tree.leafCount} leaves, pool ${S.tree.poolWei} wei`);
  }, { critical: true });

  await step("2.2", "check-merkle.mjs against the rehearsal inputs (and a 1-wei mismatch)", async () => {
    const inputs = release.standIn ? {
      ...release.inputs,
      sweepSafe: { address: S.sweepSafe, owners: S.sweepOwnerAddrs, threshold: 2, saltNonce: "0" },
    } : release.inputs;
    fs.writeFileSync(INPUTS, `${JSON.stringify(inputs, null, 2)}\n`);
    const ok = spawnSync("node", ["scripts/release/check-merkle.mjs", TREE_PATH, INPUTS], { encoding: "utf8" });
    fs.writeFileSync(path.join(OUT, "check-merkle.log"), ok.stdout + ok.stderr);
    check(ok.status === 0 && ok.stdout.includes("PASS"), "check-merkle did not pass");
    const badPath = path.join(OUT, "mainnet-inputs.off-by-one.json");
    fs.writeFileSync(badPath, JSON.stringify({ ...inputs, participationTotalWei: (PARTICIPATION_TOTAL + 1n).toString() }));
    const bad = spawnSync("node", ["scripts/release/check-merkle.mjs", TREE_PATH, badPath], { encoding: "utf8" });
    check(bad.status !== 0, "check-merkle accepted a participationTotal 1 wei off");
    note(ok.stdout.trim().split(/\r?\n/).join(" | "));
  }, { critical: true });

  // ------------------------------------------------------------------ 3
  const deployArgs = ["script", "script/DeployMainnet.s.sol", "--sig", "run(string)", INPUTS, "--rpc-url", RPC];

  await step("3.1", "Dry run with no signer: prints the plan, sends nothing", async () => {
    const r = forge(deployArgs, "dry-run.log");
    check(r.ok, "dry run failed, see dry-run.log");
    eq(await pub.getTransactionCount({ address: DEPLOYER }), S.deployerNonce0, "deployer nonce after dry run");
    for (const m of r.out.matchAll(/^\s*(descriptor chunk \d|PackedDescriptorV2|art pointer|RendererV2|RewardsDistributor|ExpansionPunksOnchainV2): (0x[0-9a-fA-F]{40}) \((?:sent, est\. gas (\d+)|already deployed, skipped)\)/gm)) {
      S.parts[m[1]] = { address: m[2], estimate: m[3] === undefined ? undefined : BigInt(m[3]) };
    }
    eq(Object.keys(S.parts).length, 8, "parts in the dry-run plan");
    // Post-deploy mode: every part already exists at the fork block, so the deploy steps are skipped
    // and the rest of the rehearsal runs against the real mainnet contracts.
    S.deployed = Object.values(S.parts).every((p) => p.estimate === undefined);
    if (S.deployed) {
      S.deployerNonce1 = S.deployerNonce0;
      note("all 8 parts already deployed at the fork block: post-deploy rehearsal against the mainnet contracts");
    }
    S.initCalldata = lineAfter(r.out, "INIT-01 calldata");
    if (!S.deployed) {
      const dry = JSON.parse(fs.readFileSync("broadcast/DeployMainnet.s.sol/1/dry-run/run-latest.json", "utf8"));
      S.dryTxs = dry.transactions.map((t) => t.transaction.input ?? t.transaction.data);
      eq(S.dryTxs.length, 8, "dry-run transactions");
    }
    S.dist = S.parts.RewardsDistributor.address;
    S.token = S.parts.ExpansionPunksOnchainV2.address;
    note(`distributor ${S.dist}, token ${S.token}, renderer ${S.parts.RendererV2.address}`);
  }, { critical: true });

  await step("3.2", "Broadcast with a key that is not the deployer is refused", async () => {
    if (S.deployed) return note("skipped: contracts already deployed");
    const r = forge([...deployArgs, "--broadcast", "--private-key", ANVIL_KEY0], "wrong-key.log");
    check(!r.ok, "forge broadcast with the wrong key");
    check(r.out.includes("No associated wallet"), "unexpected wrong-key error, see wrong-key.log");
    eq(await pub.getTransactionCount({ address: DEPLOYER }), S.deployerNonce0, "deployer nonce after refusal");
  });

  await step("3.3", "Front-run: an attacker creates two parts first (chunk 2 and the distributor)", async () => {
    if (S.deployed) return note("skipped: contracts already deployed");
    await fund(S.attacker, 100n * 10n ** 18n);
    for (const [i, name] of [[2, "descriptor chunk 2"], [6, "RewardsDistributor"]]) {
      await tx(S.attacker, CREATE2_FACTORY, S.dryTxs[i], { tag: `attacker ${name}` });
      const code = await pub.getCode({ address: S.parts[name].address });
      check(code && code !== "0x", `${name} not at its predicted address after the front-run`);
    }
    note("same initcode through the same factory: the only code that can exist at those addresses");
  });

  await step("3.4", "Deploy as the impersonated deployer: front-run parts skipped, six sent", async () => {
    if (S.deployed) return note("skipped: contracts already deployed");
    const r = forge([...deployArgs, "--broadcast", "--slow", "--unlocked", "--sender", DEPLOYER], "deploy.log");
    check(r.ok, "deploy failed, see deploy.log");
    eq((r.out.match(/already deployed, skipped/g) ?? []).length, 2, "parts skipped");
    S.deployerNonce1 = await pub.getTransactionCount({ address: DEPLOYER });
    eq(S.deployerNonce1 - S.deployerNonce0, 6, "deploy transactions sent");
    const sent = [...r.out.matchAll(/^\s*(.+?): 0x[0-9a-fA-F]{40} \(sent, est\. gas (\d+)\)/gm)].map((m) => m[1]);
    const run = JSON.parse(fs.readFileSync("broadcast/DeployMainnet.s.sol/1/run-latest.json", "utf8"));
    eq(run.receipts.length, 6, "deploy receipts");
    let total = 0n;
    run.receipts.forEach((rc, i) => {
      eq(BigInt(rc.status), 1n, `receipt ${i} status`);
      const g = BigInt(rc.gasUsed);
      total += g;
      check(g < 16_777_216n, `${sent[i]} exceeds the EIP-7825 cap`);
      cur.gas.push({ label: sent[i], gas: g });
    });
    note(`deployer gas total ${total} for six parts`);
    for (const [name, p] of Object.entries(S.parts)) {
      const code = await pub.getCode({ address: p.address });
      check(code && code !== "0x", `${name} has no code`);
    }
  }, { critical: true });

  await step("3.5", "Rerun is a no-op", async () => {
    const r = forge([...deployArgs, "--broadcast", "--unlocked", "--sender", DEPLOYER], "rerun.log");
    check(r.ok, "rerun failed, see rerun.log");
    eq(await pub.getTransactionCount({ address: DEPLOYER }), S.deployerNonce1, "deployer nonce after rerun");
    eq((r.out.match(/already deployed, skipped/g) ?? []).length, 8, "parts skipped on rerun");
  });

  const verifyArgs = ["script", "script/VerifyMainnet.s.sol", "--sig", "run(string)", INPUTS, "--rpc-url", RPC];

  await step("3.6", "VerifyMainnet refuses while the Allowance Module is enabled", async () => {
    if (!S.moduleEnabled) return note("module already removed at the fork block; nothing to refuse");
    const r = forge(verifyArgs, "verify-with-module.log");
    check(!r.ok, "verify passed with a module enabled");
    check(r.out.includes("Safe: modules are enabled"), "verify failed for a different reason, see verify-with-module.log");
  });

  await step("3.7", "VerifyMainnet catches wrong code at a predicted address (anvil_setCode, reverted)", async () => {
    const snap = await anvil.snapshot();
    const renderer = S.parts.RendererV2.address;
    await anvil.setCode({ address: renderer, bytecode: WALLET_ART.deployedBytecode.object });
    // forge forks at the latest block number, so the change must be mined to be visible.
    await anvil.mine({ blocks: 1 });
    const r = forge(verifyArgs, "verify-wrong-code.log");
    await anvil.revert({ id: snap });
    check(!r.ok, "verify passed with foreign code at the renderer address");
    check(r.out.includes("verify: code differs from local compile: RendererV2"), "verify failed for a different reason, see verify-wrong-code.log");
    note("setCode models an impossible mainnet state; CREATE2 through the factory cannot place other code there");
  });

  await step("3.8", "Treasury c1 + c2: remove the three delegates and disable the module (one MultiSend)", async () => {
    if (!S.moduleEnabled) return note("module already removed at the fork block");
    const [before] = await rd(ALLOWANCE_MODULE, SAFE_ABI, "getDelegates", [TREASURY, 0, 10]);
    eq(sortAddrs(before).join(), sortAddrs(ALLOWANCE_DELEGATES).join(), "delegates before cleanup");
    const calls = [
      ...ALLOWANCE_DELEGATES.map((d) => [ALLOWANCE_MODULE, enc(SAFE_ABI, "removeDelegate", [d, true])]),
      [TREASURY, enc(SAFE_ABI, "disableModule", [SENTINEL, ALLOWANCE_MODULE])],
    ];
    const packed = concat(calls.map(([to, data]) => encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, to, 0n, BigInt(size(data)), data])));
    const { receipt } = await safeExecApproved(TREASURY, S.treasurySigners, { to: MULTISEND_CALL_ONLY, data: enc(SAFE_ABI, "multiSend", [packed]), operation: 1 }, { tag: "c1+c2 execTransaction" });
    check(eventsOf(receipt, parseAbi(["event ExecutionSuccess(bytes32 txHash, uint256 payment)"]), TREASURY).length === 1, "Safe did not emit ExecutionSuccess");
    const [after] = await rd(ALLOWANCE_MODULE, SAFE_ABI, "getDelegates", [TREASURY, 0, 10]);
    eq(after.length, 0, "delegates after cleanup");
    const [modules, next] = await rd(TREASURY, SAFE_ABI, "getModulesPaginated", [SENTINEL, 10n]);
    eq(modules.length, 0, "treasury modules after cleanup");
    eq(next, SENTINEL, "module list terminator");
    note(`signed by ${S.treasurySigners.join(", ")} (approveHash, impersonated)`);
  }, { critical: true });

  await step("3.9", "Check treasury funding and simulate any outstanding unwrap only for the stand-in", async () => {
    if (!release.standIn) {
      check(await balance(TREASURY) >= FUNDING_TARGET, "treasury ETH below the funding target");
      return note("configured Safe rehearsal uses existing treasury ETH");
    }
    const weth = await rd(WETH, LEGACY_ABI, "balanceOf", [TREASURY]);
    const before = await balance(TREASURY);
    if (weth !== 0n) await safeExecApproved(TREASURY, S.treasurySigners, { to: WETH, data: enc(LEGACY_ABI, "withdraw", [weth]) }, { tag: "WETH.withdraw execTransaction" });
    eq(await balance(TREASURY), before + weth, "treasury ETH after unwrap");
    check(before + weth >= FUNDING_TARGET, "treasury ETH still below the funding target");
    note(`treasury ETH ${eth(before)} + ${eth(weth)} WETH = ${eth(before + weth)}; funding target ${eth(FUNDING_TARGET)}`);
  }, { critical: true });

  await step("3.10", "VerifyMainnet passes and prints the INIT-01 envelope", async () => {
    const r = forge(verifyArgs, "verify.log");
    check(r.ok, "verify failed, see verify.log");
    check(r.out.includes("INIT-01 executed from the Safe on a local fork: PASSED"), "verify did not report INIT-01 PASSED");
    S.verifyHash = lineAfter(r.out, "safeTxHash:");
    S.verifyData = r.out.match(/^\s*data:\s*\r?\n\s*(0x[0-9a-fA-F]+)/m)?.[1];
    S.verifyNonce = BigInt(r.out.match(/^\s*nonce: (\d+)/m)[1]);
    eq(S.verifyData, S.initCalldata, "verify INIT-01 data equals the dry-run calldata");
    eq(await rd(TREASURY, SAFE_ABI, "nonce"), S.verifyNonce, "verify ran against the current Safe nonce");
    note(`safeTxHash ${S.verifyHash} at Safe nonce ${S.verifyNonce}`);
  }, { critical: true });

  await step("3.11", "INIT-01 from a non-Safe account is refused", async () => {
    await expectRevert(S.attacker, S.dist, S.initCalldata, "NotInitializer", "attacker initialize", { value: FUNDING_TARGET });
    eq(await balance(S.dist), 0n, "distributor balance");
  });

  await step("3.12", "INIT-01 with the wrong amount (target - 1 wei, target + 1 wei) is refused through the Safe", async () => {
    const before = await balance(TREASURY);
    for (const value of [FUNDING_TARGET - 1n, FUNDING_TARGET + 1n]) {
      eq(await callRevert(TREASURY, S.dist, S.initCalldata, value), "IncorrectFunding", `initialize(${value})`);
      await safeExecApproved(TREASURY, S.treasurySigners, { to: S.dist, value, data: S.initCalldata }, { tag: `exec value ${value === FUNDING_TARGET - 1n ? "-1" : "+1"} wei`, expectRevert: true });
    }
    eq(await rd(TREASURY, SAFE_ABI, "nonce"), S.verifyNonce, "Safe nonce after refused INIT-01");
    eq(await balance(TREASURY), before, "treasury balance after refused INIT-01");
    eq(await rd(S.dist, DIST_ABI, "token"), zeroAddress, "distributor still uninitialized");
  });

  await step("3.13", "Seeded-storage token clone: same codehash; the distributor alone would accept it; the envelope does not", async () => {
    const runtime = await pub.getCode({ address: S.token });
    const enc32 = (types, values) => keccak256(encodeAbiParameters(types, values));
    const slots = [];
    const values = [];
    for (let base = 0n; base < 8n; base++) {
      slots.push(enc32([{ type: "address" }, { type: "uint256" }], [S.attacker, base]));
      values.push(10_000n);
    }
    slots.push(pad("0x06", { size: 32 }));
    values.push(10_000n);
    slots.push(enc32([{ type: "uint256" }, { type: "uint256" }], [S.singleId, 2n]));
    values.push(BigInt(S.attacker));
    const args = encodeAbiParameters([{ type: "bytes" }, { type: "bytes32[]" }, { type: "uint256[]" }], [runtime, slots, values]);
    const r = await tx(S.attacker, undefined, concat([CLONE_ART.bytecode.object, args]), { tag: "deploy seeded clone" });
    S.clone = r.contractAddress;
    S.tokenCodehash = keccak256(runtime);
    eq(keccak256(await pub.getCode({ address: S.clone })), S.tokenCodehash, "clone runtime codehash");
    eq(await rd(S.clone, TOKEN_ABI, "ownerOf", [S.singleId]), S.attacker, "clone forges ownership");
    const cloneInit = enc(DIST_ABI, "initialize", [S.clone, S.tokenCodehash]);
    eq(await callRevert(TREASURY, S.dist, cloneInit, FUNDING_TARGET), null, "distributor accepts the clone in isolation");
    const cloneHash = await rd(TREASURY, SAFE_ABI, "getTransactionHash", [S.dist, FUNDING_TARGET, cloneInit, 0, 0n, 0n, 0n, zeroAddress, zeroAddress, S.verifyNonce]);
    check(cloneHash.toLowerCase() !== S.verifyHash.toLowerCase(), "clone envelope hash equals the verified hash");
    note(`clone ${S.clone}: codehash equal, ownerOf(${S.singleId}) forged; its Safe hash ${cloneHash.slice(0, 18)}... differs from the verified ${S.verifyHash.slice(0, 18)}...`);
  });

  await step("3.14", "INIT-01 through the treasury Safe: exact funding and distributor state", async () => {
    S.tokenCodehash = keccak256(await pub.getCode({ address: S.token }));
    const safeBefore = await balance(TREASURY);
    const { hash, receipt } = await safeExecApproved(TREASURY, S.treasurySigners, { to: S.dist, value: FUNDING_TARGET, data: S.initCalldata }, { tag: "INIT-01 execTransaction" });
    eq(hash, S.verifyHash, "executed safeTxHash equals the VerifyMainnet hash");
    eq(safeBefore - (await balance(TREASURY)), FUNDING_TARGET, "treasury paid exactly fundingTarget");
    eq(await balance(S.dist), FUNDING_TARGET, "distributor balance");
    eq(await rd(TREASURY, SAFE_ABI, "nonce"), S.verifyNonce + 1n, "Safe nonce");
    const block = await pub.getBlock({ blockNumber: receipt.blockNumber });
    S.initBlock = receipt.blockNumber;
    S.start = await rd(S.dist, DIST_ABI, "start");
    eq(S.start, block.timestamp, "start");
    eq(await rd(S.dist, DIST_ABI, "token"), S.token, "token");
    eq(S.initCalldata, enc(DIST_ABI, "initialize", [S.token, S.tokenCodehash]), "INIT-01 committed the token runtime codehash");
    S.base = await rd(S.dist, DIST_ABI, "basePerPunk");
    eq(S.base, (FUNDING_TARGET - PARTICIPATION_TOTAL) / 10_000n, "basePerPunk");
    eq(await rd(S.dist, DIST_ABI, "participationTotal"), PARTICIPATION_TOTAL, "participationTotal");
    eq(await rd(S.dist, DIST_ABI, "sweepAddress"), S.sweepSafe, "sweepAddress");
    eq(await rd(S.dist, DIST_ABI, "merkleRoot"), S.tree.root, "merkleRoot");
    note(`Safe paid ${FUNDING_TARGET} wei; basePerPunk ${S.base} wei; start ${S.start}`);
  }, { critical: true });

  await step("3.15", "INIT-01 a second time is refused, even with the Safe able to pay", async () => {
    const snap = await anvil.snapshot();
    try {
      await anvil.setBalance({ address: TREASURY, value: (await balance(TREASURY)) + FUNDING_TARGET });
      eq(await callRevert(TREASURY, S.dist, S.initCalldata, FUNDING_TARGET), "AlreadyInitialized", "second initialize");
      eq(await callRevert(TREASURY, S.dist, enc(DIST_ABI, "initialize", [S.clone, S.tokenCodehash]), FUNDING_TARGET), "AlreadyInitialized", "clone initialize");
      await safeExecApproved(TREASURY, S.treasurySigners, { to: S.dist, value: FUNDING_TARGET, data: S.initCalldata }, { tag: "second INIT-01 exec", expectRevert: true });
      eq(await balance(S.dist), FUNDING_TARGET, "distributor balance after the replay");
    } finally {
      await anvil.revert({ id: snap });
    }
  });

  await step("3.16", "The seeded clone has no route to distributor ETH after INIT-01", async () => {
    const before = await balance(S.dist);
    await expectRevert(S.attacker, S.clone, enc(TOKEN_ABI, "migrate", [S.singleId]), "RewardsNotInitialized", "clone.migrate");
    await expectRevert(S.attacker, S.clone, enc(TOKEN_ABI, "migrateBatch", [[]]), "RewardsNotInitialized", "clone.migrateBatch([])");
    await expectRevert(S.attacker, S.dist, enc(DIST_ABI, "onMigrate", [S.attacker, 10_000n]), "OnlyToken", "direct onMigrate");
    await expectRevert(S.attacker, S.clone, keccak256(toHex("retryRewards()")).slice(0, 10), "(empty revert)", "removed retryRewards()");
    eq(await balance(S.dist), before, "distributor balance");
    eq(await rd(S.dist, DIST_ABI, "migratedCount", [S.attacker]), 0n, "attacker latch weight");
    eq(await rd(S.dist, DIST_ABI, "totalYear1"), 0n, "totalYear1");
    note("residual (documented by W1a): the clone still forges NFT ownership, so creation lineage stays part of verification");
  });

  // ------------------------------------------------------------------ 4
  async function approveLegacy(holder) {
    await fund(holder);
    await tx(holder, LEGACY, enc(LEGACY_ABI, "setApprovalForAll", [S.token, true]), { record: false });
  }

  async function assertMigrated(holder, ids) {
    for (const id of ids) {
      eq(await rd(S.token, TOKEN_ABI, "ownerOf", [id]), holder, `new ownerOf(${id})`);
      eq(await rd(LEGACY, LEGACY_ABI, "ownerOf", [id]), DEAD, `legacy ownerOf(${id})`);
    }
    S.migrated.push(...ids);
  }

  function hookEvents(receipt) {
    const ev = eventsOf(receipt, [...DIST_ABI, ...TOKEN_ABI]);
    return {
      paid: ev.filter((e) => e.eventName === "BaseRewardPaid"),
      pending: ev.filter((e) => e.eventName === "BaseRewardPending"),
      failed: ev.filter((e) => e.eventName === "RewardsHookFailed"),
      late: ev.filter((e) => e.eventName === "LateMigration"),
      migrated: ev.filter((e) => e.eventName === "Migrated"),
    };
  }

  await step("4.1", "Single-punk EOA migrates; base reward paid in the same transaction", async () => {
    await approveLegacy(S.single);
    const before = await balance(S.single);
    const r = await tx(S.single, S.token, enc(TOKEN_ABI, "migrate", [S.singleId]), { tag: "migrate(1)" });
    const ev = hookEvents(r);
    eq(ev.paid.length, 1, "BaseRewardPaid events");
    eq(ev.paid[0].args.amount, S.base, "BaseRewardPaid amount");
    eq(ev.failed.length, 0, "RewardsHookFailed events");
    eq((await balance(S.single)) - before, S.base - r.fee, "holder balance delta = basePerPunk - fee");
    await assertMigrated(S.single, [S.singleId]);
  });

  await step("4.2", "Batch of 26 (above the cap) reverts with BatchTooLarge and moves nothing", async () => {
    await approveLegacy(S.multi);
    await expectRevert(S.multi, S.token, enc(TOKEN_ABI, "migrateBatch", [S.multiIds]), "BatchTooLarge", "migrateBatch(26)");
    for (const id of S.multiIds) eq(await rd(LEGACY, LEGACY_ABI, "ownerOf", [id]), S.multi, `legacy ownerOf(${id})`);
  });

  await step("4.3", "Multi-punk EOA migrates a batch of 25 (the cap)", async () => {
    const ids = S.multiIds.slice(0, 25);
    const before = await balance(S.multi);
    const r = await tx(S.multi, S.token, enc(TOKEN_ABI, "migrateBatch", [ids]), { tag: "migrateBatch(25)" });
    const ev = hookEvents(r);
    eq(ev.migrated.length, 25, "Migrated events");
    eq(ev.paid.length, 1, "BaseRewardPaid events");
    eq(ev.paid[0].args.amount, 25n * S.base, "BaseRewardPaid amount");
    eq((await balance(S.multi)) - before, 25n * S.base - r.fee, "holder balance delta = 25 x basePerPunk - fee");
    await assertMigrated(S.multi, ids);
  });

  await step("4.4", "Contract-wallet holder: a real 2-of-2 Safe 1.3.0 migrates through execTransaction", async () => {
    const before = await balance(SAFE_HOLDER);
    await safeExecApproved(SAFE_HOLDER, S.safeHolderOwners, { to: LEGACY, data: enc(LEGACY_ABI, "setApprovalForAll", [S.token, true]) }, { tag: "Safe setApprovalForAll" });
    const { receipt } = await safeExecApproved(SAFE_HOLDER, S.safeHolderOwners, { to: S.token, data: enc(TOKEN_ABI, "migrateBatch", [S.safeIds]) }, { tag: `Safe migrateBatch(${S.safeIds.length})` });
    const ev = hookEvents(receipt);
    eq(ev.paid.length, 1, "BaseRewardPaid events");
    eq(ev.paid[0].args.migrator, SAFE_HOLDER, "paid migrator");
    eq((await balance(SAFE_HOLDER)) - before, BigInt(S.safeIds.length) * S.base, "Safe balance delta (executor pays gas)");
    await assertMigrated(SAFE_HOLDER, S.safeIds);
  });

  await step("4.5", "NFTX vault 255 (impersonated) migrates; it rejects ETH, so the reward goes to pending", async () => {
    await fund(NFTX_VAULT);
    await tx(NFTX_VAULT, LEGACY, enc(LEGACY_ABI, "setApprovalForAll", [S.token, true]), { record: false });
    const r = await tx(NFTX_VAULT, S.token, enc(TOKEN_ABI, "migrate", [S.vaultId]), { tag: "vault migrate(1)" });
    const ev = hookEvents(r);
    eq(ev.pending.length, 1, "BaseRewardPending events");
    eq(ev.failed.length, 0, "RewardsHookFailed events");
    eq(await rd(S.dist, DIST_ABI, "pending", [NFTX_VAULT]), S.base, "vault pending credit");
    eq(await rd(S.dist, DIST_ABI, "migratedCount", [NFTX_VAULT]), 1n, "vault latch weight");
    await assertMigrated(NFTX_VAULT, [S.vaultId]);
    note("impersonation only: the live vault has no code path that calls migrate; its pending credit is left to forfeit at day 365");
  });

  await step("4.6", "ETH-rejecting smart wallet (not impersonated): pending credit, then withdrawPending to another address", async () => {
    const id = S.multiIds[25];
    await fund(S.walletOwner);
    const created = await tx(S.walletOwner, undefined, concat([WALLET_ART.bytecode.object, encodeAbiParameters([{ type: "address" }], [S.walletOwner])]), { tag: "deploy RejectingWallet" });
    S.rejecting = created.contractAddress;
    await tx(S.multi, LEGACY, enc(LEGACY_ABI, "transferFrom", [S.multi, S.rejecting, id]), { record: false });
    const exec = (to, data, opts = {}) => tx(S.walletOwner, S.rejecting, encodeFunctionData({ abi: WALLET_ART.abi, functionName: "exec", args: [to, data] }), opts);
    await exec(LEGACY, enc(LEGACY_ABI, "setApprovalForAll", [S.token, true]), { record: false });
    const r = await exec(S.token, enc(TOKEN_ABI, "migrate", [id]), { tag: "wallet migrate(1)" });
    const ev = hookEvents(r);
    eq(ev.pending.length, 1, "BaseRewardPending events");
    eq(ev.failed.length, 0, "RewardsHookFailed events (a rejecting receiver must not fail the hook)");
    eq(await rd(S.dist, DIST_ABI, "pending", [S.rejecting]), S.base, "pending credit");
    const destBefore = await balance(S.pendingDest);
    await exec(S.dist, enc(DIST_ABI, "withdrawPending", [S.pendingDest]), { tag: "withdrawPending" });
    eq((await balance(S.pendingDest)) - destBefore, S.base, "withdrawPending paid exactly basePerPunk");
    eq(await rd(S.dist, DIST_ABI, "pending", [S.rejecting]), 0n, "pending after withdrawal");
    const again = encodeFunctionData({ abi: WALLET_ART.abi, functionName: "exec", args: [S.dist, enc(DIST_ABI, "withdrawPending", [S.pendingDest])] });
    await expectRevert(S.walletOwner, S.rejecting, again, "NothingPending", "second withdrawPending");
    await assertMigrated(S.rejecting, [id]);
  });

  await step("4.7", "tokenURI renders for every migrated ID", async () => {
    let maxGas = 0n;
    for (const id of S.migrated) {
      const uri = await rd(S.token, TOKEN_ABI, "tokenURI", [id]);
      check(uri.startsWith("data:application/json;base64,"), `tokenURI(${id}) prefix`);
      const json = JSON.parse(Buffer.from(uri.slice(29), "base64").toString("utf8"));
      eq(json.name, `ExpansionPunk #${id}`, `tokenURI(${id}) name`);
      check(json.image.startsWith("data:image/svg+xml;base64,"), `tokenURI(${id}) image`);
      const g = await pub.estimateGas({ to: S.token, data: enc(TOKEN_ABI, "tokenURI", [id]) });
      if (g > maxGas) maxGas = g;
    }
    eq(await rd(S.token, TOKEN_ABI, "totalMigrated"), BigInt(S.migrated.length), "totalMigrated");
    eq(await rd(S.dist, DIST_ABI, "totalYear1"), BigInt(S.migrated.length), "totalYear1");
    eq(await rd(S.dist, DIST_ABI, "pending", [NFTX_VAULT]), S.base, "pending(vault) is the vault's base credit");
    note(`${S.migrated.length} IDs render; max tokenURI estimateGas ${maxGas}`);
  });

  // ------------------------------------------------------------------ 5
  const claimData = (address, to) => {
    const leaf = leafOf(address);
    return enc(DIST_ABI, "claimParticipation", [BigInt(leaf.amountWei), leaf.proof, to]);
  };

  await step("5.1", "Valid participation claim (single-punk EOA)", async () => {
    const amount = BigInt(leafOf(S.single).amountWei);
    const before = await balance(S.single);
    const r = await tx(S.single, S.dist, claimData(S.single, S.single), { tag: "claimParticipation" });
    eq((await balance(S.single)) - before, amount - r.fee, "claimant balance delta");
    eq(await rd(S.dist, DIST_ABI, "participationPaid"), amount, "participationPaid");
    note(`paid ${amount} wei`);
  });

  await step("5.2", "Double claim is refused", async () => {
    await expectRevert(S.single, S.dist, claimData(S.single, S.single), "AlreadyClaimed", "second claim");
  });

  await step("5.3", "Claim from a tree wallet that holds and migrated no punk is refused", async () => {
    await fund(S.idle);
    await expectRevert(S.idle, S.dist, claimData(S.idle, S.idle), "NotMigrated", "claim without migration");
  });

  await step("5.4", "Claim with the wrong amount is refused", async () => {
    const leaf = leafOf(S.multi);
    await expectRevert(S.multi, S.dist, enc(DIST_ABI, "claimParticipation", [BigInt(leaf.amountWei) + 1n, leaf.proof, S.multi]), "InvalidProof", "claim amount + 1");
  });

  await step("5.5", "participationPaid cap on the deployed bytecode (storage poke inside a reverted snapshot)", async () => {
    const paid = await rd(S.dist, DIST_ABI, "participationPaid");
    let slot;
    for (let i = 0n; i < 40n && slot === undefined; i++) {
      const v = await pub.getStorageAt({ address: S.dist, slot: toHex(i, { size: 32 }) });
      if (BigInt(v) === paid) slot = i;
    }
    check(slot !== undefined, "participationPaid slot not found");
    const amount = BigInt(leafOf(S.multi).amountWei);
    const snap = await anvil.snapshot();
    try {
      const poke = async (value) => anvil.setStorageAt({ address: S.dist, index: toHex(slot, { size: 32 }), value: toHex(value, { size: 32 }) });
      await poke(PARTICIPATION_TOTAL - amount + 1n);
      eq(await rd(S.dist, DIST_ABI, "participationPaid"), PARTICIPATION_TOTAL - amount + 1n, "poked participationPaid");
      eq(await callRevert(S.multi, S.dist, claimData(S.multi, S.multi)), "ParticipationCapExceeded", "claim 1 wei over the cap");
      await poke(PARTICIPATION_TOTAL - amount);
      eq(await callRevert(S.multi, S.dist, claimData(S.multi, S.multi)), null, "claim landing exactly on the cap");
    } finally {
      await anvil.revert({ id: snap });
    }
    eq(await rd(S.dist, DIST_ABI, "participationPaid"), paid, "participationPaid restored");
    note(`participationPaid is slot ${slot}; a tree that sums to participationTotal can never reach the cap, so the check needs a poke`);
  });

  await step("5.6", "Contract wallet claims: the Safe holder claims participation through execTransaction", async () => {
    const amount = BigInt(leafOf(SAFE_HOLDER).amountWei);
    const before = await balance(SAFE_HOLDER);
    await safeExecApproved(SAFE_HOLDER, S.safeHolderOwners, { to: S.dist, data: claimData(SAFE_HOLDER, SAFE_HOLDER) }, { tag: "Safe claimParticipation" });
    eq((await balance(SAFE_HOLDER)) - before, amount, "Safe balance delta");
  });

  await step("5.7", "Redirected claim: the multi-punk EOA claims to another address", async () => {
    const amount = BigInt(leafOf(S.multi).amountWei);
    const before = await balance(S.redirect);
    await tx(S.multi, S.dist, claimData(S.multi, S.redirect), { tag: "claimParticipation(to)" });
    eq((await balance(S.redirect)) - before, amount, "redirect balance delta");
    eq(await rd(S.dist, DIST_ABI, "participationClaimed", [S.multi]), true, "claimed flag is on the claimant");
  });

  // ------------------------------------------------------------------ 6
  await step("6.1", "Day 365: a late migration mints but pays nothing and earns no latch weight", async () => {
    await warpTo(S.start + 365n * DAY);
    await approveLegacy(S.late);
    const before = await balance(S.late);
    const r = await tx(S.late, S.token, enc(TOKEN_ABI, "migrate", [S.lateId]), { tag: "late migrate(1)" });
    const ev = hookEvents(r);
    eq(ev.late.length, 1, "LateMigration events");
    eq(ev.paid.length + ev.pending.length + ev.failed.length, 0, "reward events on a late migration");
    eq((await balance(S.late)) - before, -r.fee, "late migrator balance delta = -fee");
    eq(await rd(S.dist, DIST_ABI, "totalLate"), 1n, "totalLate");
    eq(await rd(S.dist, DIST_ABI, "migratedCount", [S.late]), 0n, "late migrator latch weight");
    await assertMigrated(S.late, [S.lateId]);
  });

  await step("6.2", "After day 365: participation and withdrawPending are closed; the vault's pending stays in the pot", async () => {
    await expectRevert(S.late, S.dist, claimData(S.late, S.late), "WindowClosed", "participation after day 365");
    await expectRevert(NFTX_VAULT, S.dist, enc(DIST_ABI, "withdrawPending", [S.vaultDest]), "WindowClosed", "withdrawPending after day 365");
    await expectRevert(S.outsider, S.dist, enc(DIST_ABI, "sweep"), "SweepNotOpen", "sweep before day 730");
  });

  await step("6.3", "Latch: pro-rata shares of the whole balance for year-1 migrators", async () => {
    S.latchPot = await balance(S.dist);
    const totalYear1 = await rd(S.dist, DIST_ABI, "totalYear1");
    const claimers = [
      [S.single, 1n, (to) => tx(S.single, S.dist, enc(DIST_ABI, "claimLatch", [to]), { tag: "claimLatch(1)" })],
      [S.multi, 25n, (to) => tx(S.multi, S.dist, enc(DIST_ABI, "claimLatch", [to]), { tag: "claimLatch(25)" })],
      [SAFE_HOLDER, BigInt(S.safeIds.length), (to) => safeExecApproved(SAFE_HOLDER, S.safeHolderOwners, { to: S.dist, data: enc(DIST_ABI, "claimLatch", [to]) }, { tag: "Safe claimLatch" })],
      [S.rejecting, 1n, (to) => tx(S.walletOwner, S.rejecting, encodeFunctionData({ abi: WALLET_ART.abi, functionName: "exec", args: [S.dist, enc(DIST_ABI, "claimLatch", [to])] }), { tag: "wallet claimLatch(to)" })],
    ];
    for (const [who, count, claim] of claimers) {
      eq(await rd(S.dist, DIST_ABI, "migratedCount", [who]), count, `${who} latch weight`);
      const to = who === S.rejecting ? S.pendingDest : who;
      const before = await balance(to);
      const r = await claim(to);
      const receipt = r.receipt ?? r;
      const share = (S.latchPot * count) / totalYear1;
      const paid = (await balance(to)) - before + (to === who && who !== SAFE_HOLDER ? receipt.fee : 0n);
      eq(paid, share, `${who} latch share`);
    }
    eq(await rd(S.dist, DIST_ABI, "latchPot"), S.latchPot, "latchPot snapshot");
    await expectRevert(S.single, S.dist, enc(DIST_ABI, "claimLatch", [S.single]), "AlreadyClaimed", "second latch claim");
    await expectRevert(S.late, S.dist, enc(DIST_ABI, "claimLatch", [S.late]), "NotMigrated", "late migrator latch claim");
    note(`latchPot ${S.latchPot} wei over ${totalYear1} year-1 punks; the vault's 1-punk share is left unclaimed`);
  });

  await step("6.4", "Day 730 sweep sends the entire residue to the designated Safe", async () => {
    await warpTo(S.start + 730n * DAY);
    await expectRevert(NFTX_VAULT, S.dist, enc(DIST_ABI, "claimLatch", [S.vaultDest]), "WindowClosed", "latch after day 730");
    await expectRevert(S.attacker, S.dist, concat([keccak256(toHex("sweep(address)")).slice(0, 10), pad(S.attacker, { size: 32 })]), "(empty revert)", "sweep(attacker)");
    const residue = await balance(S.dist);
    const safeBefore = await balance(S.sweepSafe);
    const attackerBefore = await balance(S.attacker);
    const r = await tx(S.attacker, S.dist, enc(DIST_ABI, "sweep"), { tag: "sweep() by attacker" });
    eq((await balance(S.sweepSafe)) - safeBefore, residue, "sweep Safe received the residue");
    eq((await balance(S.attacker)) - attackerBefore, -r.fee, "attacker gained nothing");
    eq(await balance(S.dist), 0n, "distributor balance after sweep");
    await expectRevert(S.outsider, S.dist, enc(DIST_ABI, "sweep"), "AlreadySwept", "second sweep");
    await expectRevert(S.outsider, S.dist, "0x", "AlreadySwept", "ETH sent after the sweep", { value: 1n });
    S.residue = residue;
    note(`swept ${residue} wei to ${S.sweepSafe}; sweepAddress is a constructor immutable covered by the verified codehash`);
  });

  await step("6.5", "The sweep Safe needs 2 signatures to move the swept ETH", async () => {
    const amount = await balance(S.sweepSafe);
    const exec = (from, to, tag, expectRevert) => !release.standIn
      ? safeExecApproved(S.sweepSafe, S.sweepOwnerAddrs.slice(from, to), { to: S.sweepPayout, value: amount }, { tag, expectRevert })
      : safeExecSigned(S.sweepSafe, S.sweepOwners.slice(from, to), { to: S.sweepPayout, value: amount }, { tag, expectRevert });
    await exec(0, 1, "1 signature exec", true);
    const before = await balance(S.sweepPayout);
    await exec(1, 3, "2 signatures exec", false);
    eq((await balance(S.sweepPayout)) - before, amount, "payout received");
    eq(await balance(S.sweepSafe), 0n, "sweep Safe balance");
  });

  await step("6.6", "Wei accounting from the distributor's own logs: payouts + sweep = fundingTarget", async () => {
    const logs = await pub.getLogs({ address: S.dist, fromBlock: S.initBlock, toBlock: "latest" });
    const sums = { BaseRewardPaid: 0n, PendingWithdrawn: 0n, ParticipationClaimed: 0n, LatchClaimed: 0n, Swept: 0n, BaseRewardPending: 0n };
    const counts = {};
    for (const log of logs) {
      const e = decodeEventLog({ abi: DIST_ABI, data: log.data, topics: log.topics });
      counts[e.eventName] = (counts[e.eventName] ?? 0) + 1;
      if (e.eventName in sums) sums[e.eventName] += e.args.amount;
    }
    const out = sums.BaseRewardPaid + sums.PendingWithdrawn + sums.ParticipationClaimed + sums.LatchClaimed + sums.Swept;
    eq(out, FUNDING_TARGET, "sum of payouts + sweep");
    eq(sums.BaseRewardPaid + sums.BaseRewardPending, S.base * (await rd(S.dist, DIST_ABI, "totalYear1")), "base credited = basePerPunk x totalYear1");
    eq(sums.ParticipationClaimed, await rd(S.dist, DIST_ABI, "participationPaid"), "participation events = participationPaid");
    eq(S.latchPot, FUNDING_TARGET - sums.BaseRewardPaid - sums.PendingWithdrawn - sums.ParticipationClaimed, "latch pot = funding - year-1 payouts");
    eq(sums.Swept, S.residue, "Swept event = residue");
    eq(await balance(S.dist), 0n, "distributor ends empty");
    S.ledger = { fundingTarget: FUNDING_TARGET, ...sums, total: out, counts };
    for (const [k, v] of Object.entries(sums)) {
      note(`${k.padEnd(21)} ${v.toString().padStart(22)} wei${k === "BaseRewardPending" ? " (credit only; not an outflow)" : ""}`);
    }
    note(`${"total out".padEnd(21)} ${out.toString().padStart(22)} wei = fundingTarget`);
  });
}

function writeSummary() {
  const rows = steps.map((s) => `| ${s.id} | ${s.name} | ${s.status} | ${s.gas.map((g) => `${g.label}: ${g.gas}`).join("<br>")} |`);
  const md = [
    `# Fork rehearsal summary (block ${FORK_BLOCK})`,
    "",
    release.standIn ? "**Local stand-in sweep Safe. Do not use these addresses or hashes for signing.**" : "Using the configured sweep Safe on a local fork.",
    "",
    "| Step | What | Result | Gas used |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "## Notes",
    "",
    ...steps.flatMap((s) => s.notes.map((n) => `- ${s.id}: ${n}`)),
    "",
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "summary.md"), md);
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({ forkBlock: FORK_BLOCK, steps, ledger: S.ledger, actors: { ...S, tree: undefined, dryTxs: undefined, sweepOwners: S.sweepOwnerAddrs } }, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}

let aborted;
try {
  await run();
} catch (e) {
  if (!(e instanceof Abort)) throw e;
  aborted = e.message;
}
writeSummary();
const failed = steps.filter((s) => s.status !== "PASS");
console.log(`\n${steps.length - failed.length}/${steps.length} steps passed${aborted ? `; stopped: ${aborted}` : ""}. Summary in ${OUT}/summary.md`);
if (failed.length || aborted) {
  console.log(`FAILED: ${failed.map((s) => s.id).join(", ")}`);
  process.exit(1);
}
console.log("REHEARSAL PASSED");
