// Read-only. Print the unsigned Safe 1.5.0 creation call after a successful
// Ethereum eth_call. --offline prints the prediction and setup fields only.
import { pathToFileURL } from "node:url";
import {
  createPublicClient, encodeFunctionData, encodePacked, getCreate2Address,
  http, isAddress, keccak256, parseAbi, zeroAddress,
} from "viem";
import { sweepOwners } from "./rehearsal-inputs.mjs";

const factory = "0x14F2982D601c9458F93bd70B218933A6f8165e7b";
const singleton = "0xFf51A5898e281Db6DfC7855790607438dF2ca44b";
const handler = "0x3EfCBb83A4A7AfcB4F68D501E2c2203a38be77f4";
// keccak256(factory.proxyCreationCode() ++ abi.encode(singleton)).
// A live simulation must independently return the same predicted address.
const bytecodeHash = "0x9dd695a8d96e2c0f6ede304e13cc2efe754fa353b7389a23340c9317113bc975";
const abi = parseAbi([
  "function setup(address[],uint256,address,bytes,address,address,uint256,address)",
  "function createProxyWithNonce(address,bytes,uint256) returns (address)",
]);

export function prepareSweepSafe(addresses) {
  if (addresses.length !== 3 || addresses.some((owner) => !isAddress(owner))) {
    throw new Error("Provide three Ethereum owner addresses in setup order. Check mixed-case checksums.");
  }
  const owners = sweepOwners(addresses);
  if (owners.some((owner) => [1n, 0xdeadn].includes(BigInt(owner)))) {
    throw new Error("A sentinel or burn address cannot be an owner");
  }
  const initializer = encodeFunctionData({
    abi, functionName: "setup",
    args: [owners, 2n, zeroAddress, "0x", handler, zeroAddress, 0n, zeroAddress],
  });
  const salt = keccak256(encodePacked(["bytes32", "uint256"], [keccak256(initializer), 0n]));
  const address = getCreate2Address({ from: factory, salt, bytecodeHash });
  if (owners.includes(address)) throw new Error("A Safe cannot be its own owner");
  return {
    chainId: 1, factory, singleton, handler,
    sweepSafe: { address, owners, threshold: 2, saltNonce: "0", chainSpecific: false },
    data: encodeFunctionData({ abi, functionName: "createProxyWithNonce", args: [singleton, initializer, 0n] }),
  };
}

export async function simulateSweepSafe(client, plan) {
  if (await client.getChainId() !== 1) throw new Error("Expected Ethereum mainnet");
  const blockNumber = await client.getBlockNumber();
  const { address } = plan.sweepSafe;
  if (await client.getCode({ address, blockNumber })) throw new Error("Safe address already deployed. Verify it before proceeding.");
  const tx = { to: factory, data: plan.data };
  const { data } = await client.call({ ...tx, blockNumber });
  if (data?.toLowerCase() !== "0x" + address.slice(2).toLowerCase().padStart(64, "0")) {
    throw new Error("Factory simulation disagrees with the predicted Safe address");
  }
  return { simulatedAtBlock: blockNumber.toString(), unsignedTransaction: { ...tx, value: "0" } };
}

async function main(args) {
  const offline = args[0] === "--offline";
  const plan = prepareSweepSafe(offline ? args.slice(1) : args);
  const { data, ...preview } = plan;
  if (offline) {
    console.log(JSON.stringify({ status: "Offline prediction only", ...preview }, null, 2));
    return;
  }
  if (!process.env.MAINNET_RPC_URL) throw new Error("Set MAINNET_RPC_URL or use --offline before the three owners");
  const client = createPublicClient({ transport: http(process.env.MAINNET_RPC_URL) });
  const result = await simulateSweepSafe(client, plan);
  console.log(JSON.stringify({ status: "Simulated only", ...preview, ...result }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.shortMessage ?? error.message);
    process.exitCode = 1;
  });
}
