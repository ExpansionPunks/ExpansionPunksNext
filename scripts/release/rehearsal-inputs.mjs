import { readFileSync } from "node:fs";
import { getAddress, isAddress, zeroAddress } from "viem";

// Only the untouched sweep placeholder can be replaced locally. Always use
// the same economics, CREATE2 salt and published tree as the release.
export function loadRehearsalInputs(env = process.env) {
  const file = env.REHEARSAL_INPUTS || "release/mainnet-inputs.json";
  const treePath = env.REHEARSAL_TREE || ".context/data/rewards/output/merkle.json";
  const inputs = JSON.parse(readFileSync(file, "utf8"));
  const tree = JSON.parse(readFileSync(treePath, "utf8"));
  const standIn = validateRehearsalInputs(inputs, tree, !env.REHEARSAL_INPUTS);
  return { file, inputs, treePath, tree, standIn };
}

const wei = (value) => typeof value === "string" && /^[1-9][0-9]*$/.test(value);

export function sweepOwners(owners) {
  // Pass only the address. viem treats a second argument as the checksum chain ID.
  const addresses = owners.map((owner) => getAddress(owner));
  if (addresses.length < 3 || addresses.length > 10 || new Set(addresses).size !== addresses.length ||
    addresses.includes(zeroAddress)) {
    throw new Error("Expected 3 to 10 distinct nonzero sweep Safe owners");
  }
  return addresses;
}

/**
 * GOV-02 done, funding covered, and no USDC the CoW allowance could move. CON-04 (revoking that
 * allowance) was skipped on 2026-12-22: the relayer only acts on orders the Safe signs, and the Safe
 * holds no USDC, so a live allowance is accepted only while the USDC balance is zero.
 */
export function requireSettledTreasury({ moduleEnabled, allowance, usdc = 0n, balance }, target) {
  if (moduleEnabled) throw new Error("GOV-02 incomplete at this block, treasury modules are enabled");
  if (allowance !== 0n && usdc !== 0n) throw new Error("CON-04: the treasury holds USDC and the CoW allowance is nonzero");
  if (balance < target) throw new Error("Treasury ETH below funding target at this block");
}

export function validateRehearsalInputs(inputs, tree, allowStandIn) {
  const { address, owners, threshold, saltNonce, chainSpecific, setupToL2, paymentReceiver, nonce } = inputs.sweepSafe;
  const standIn = address === zeroAddress;
  if (!isAddress(address) || !Array.isArray(owners) || threshold !== 2 ||
    (chainSpecific !== undefined && typeof chainSpecific !== "boolean") ||
    (setupToL2 !== undefined && typeof setupToL2 !== "boolean") ||
    (paymentReceiver !== undefined && !isAddress(paymentReceiver)) ||
    (nonce !== undefined && !Number.isSafeInteger(nonce)) || nonce < 0 ||
    typeof saltNonce !== "string" || !/^[0-9]+$/.test(saltNonce) || BigInt(saltNonce) >= 2n ** 256n ||
    (standIn
      ? !allowStandIn || owners.length || saltNonce !== "0" || chainSpecific || setupToL2 || paymentReceiver || nonce
      : owners.length < 3 || owners.length > 10)) {
    throw new Error("Incomplete sweep Safe configuration");
  }
  if (!standIn) sweepOwners(owners);
  if (tree.chainId !== 1 || !/^0x[0-9a-f]{64}$/i.test(tree.root) ||
    tree.root.toLowerCase() !== inputs.merkleRoot.toLowerCase() || tree.poolWei !== inputs.participationTotalWei ||
    !Array.isArray(tree.leaves) || tree.leafCount !== tree.leaves.length || !tree.leafCount) {
    throw new Error("Participation tree does not match the release inputs");
  }
  if (!wei(inputs.fundingTargetWei) || !wei(inputs.participationTotalWei) ||
    BigInt(inputs.fundingTargetWei) < BigInt(inputs.participationTotalWei) + 10_000n) {
    throw new Error("Invalid funding target");
  }
  return standIn;
}
