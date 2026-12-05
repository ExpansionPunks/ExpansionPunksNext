import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createPublicClient, http, parseAbiItem } from "viem";
import { sepolia } from "viem/chains";

const DEFAULT_LEGACY = "0x6C00D23a03Fe18e873963f4DCCFD48cAcCbA9Fd7";
const DEFAULT_CURRENT = "0x636BBEf25151500e61bA39A38d1C32DD6eFB3Ed6";
const DEFAULT_FROM_BLOCK = 10893048n;
const RANGE = 9999n;
const PAUSE_MS = 350;
const OUTPUT = resolve("apps/web/public/inventory/sepolia.json");

const localEnv = await readLocalEnv(".env");
const webEnv = await readLocalEnv("apps/web/.env.local");
const rpcUrl =
  process.env.SEPOLIA_RPC_URL ??
  webEnv.NEXT_PUBLIC_SEPOLIA_RPC_URL ??
  localEnv.SEPOLIA_RPC_URL;
if (!rpcUrl) throw new Error("SEPOLIA_RPC_URL is required.");

const contracts = [
  process.env.SEPOLIA_LEGACY ??
    webEnv.NEXT_PUBLIC_SEPOLIA_LEGACY ??
    DEFAULT_LEGACY,
  process.env.SEPOLIA_CURRENT ??
    webEnv.NEXT_PUBLIC_SEPOLIA_CURRENT ??
    DEFAULT_CURRENT,
];
const fromBlock = BigInt(
  process.env.SEPOLIA_FROM_BLOCK ??
    webEnv.NEXT_PUBLIC_SEPOLIA_FROM_BLOCK ??
    DEFAULT_FROM_BLOCK,
);
const client = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);
const blockNumber = await client.getBlockNumber();
const ownership = {};

for (const address of contracts) {
  const owners = new Map();

  for (let start = fromBlock; start <= blockNumber; start += RANGE + 1n) {
    const end = start + RANGE < blockNumber ? start + RANGE : blockNumber;
    const logs = await retry(() =>
      client.getLogs({
        address,
        event: transferEvent,
        fromBlock: start,
        toBlock: end,
      }),
    );

    for (const log of logs) {
      const tokenId = log.args.tokenId;
      const to = log.args.to?.toLowerCase();
      if (tokenId === undefined || !to) continue;
      if (to === "0x0000000000000000000000000000000000000000") {
        owners.delete(tokenId);
      } else {
        owners.set(tokenId, to);
      }
    }

    await pause(PAUSE_MS);
  }

  const wallets = {};
  for (const [tokenId, owner] of owners) {
    (wallets[owner] ??= []).push(Number(tokenId));
  }
  for (const ids of Object.values(wallets)) ids.sort((left, right) => left - right);
  ownership[address.toLowerCase()] = wallets;
}

const snapshot = {
  chainId: sepolia.id,
  blockNumber: blockNumber.toString(),
  contracts: ownership,
};

await mkdir(dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, JSON.stringify(snapshot));
console.log(
  JSON.stringify({
    blockNumber: snapshot.blockNumber,
    contracts: Object.fromEntries(
      Object.entries(ownership).map(([address, wallets]) => [
        address,
        Object.values(wallets).reduce((sum, ids) => sum + ids.length, 0),
      ]),
    ),
    output: OUTPUT,
  }),
);

async function retry(request) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      lastError = error;
      if (attempt < 4) await pause(PAUSE_MS * 2 ** attempt);
    }
  }
  throw lastError;
}

function pause(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));
}

async function readLocalEnv(path) {
  try {
    const text = await readFile(path, "utf8");
    return Object.fromEntries(
      text
        .split("\n")
        .filter((line) => line && !line.startsWith("#") && line.includes("="))
        .map((line) => {
          const split = line.indexOf("=");
          return [line.slice(0, split).trim(), line.slice(split + 1).trim()];
        }),
    );
  } catch {
    return {};
  }
}