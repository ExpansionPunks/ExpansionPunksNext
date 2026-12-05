type Leaf = { address: string; amountWei: string; proof: `0x${string}`[] };
type MerkleFile = { root: `0x${string}`; poolWei: string; leaves: Leaf[] };

export function lookupParticipation(
  merkle: { leaves: { address: string; amountWei: string; proof: string[] }[] },
  address: string,
): { amountWei: string; proof: `0x${string}`[] } | null {
  const want = address.toLowerCase();
  const leaf = merkle.leaves.find((l) => l.address.toLowerCase() === want);
  return leaf ? { amountWei: leaf.amountWei, proof: leaf.proof as `0x${string}`[] } : null;
}

const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const DECIMAL_RE = /^\d+$/;

function isValidLeaf(value: unknown): value is Leaf {
  if (!value || typeof value !== "object") return false;
  const leaf = value as Record<string, unknown>;
  return (
    typeof leaf.address === "string" &&
    ADDRESS_RE.test(leaf.address) &&
    typeof leaf.amountWei === "string" &&
    DECIMAL_RE.test(leaf.amountWei) &&
    Array.isArray(leaf.proof) &&
    leaf.proof.every((item) => typeof item === "string" && BYTES32_RE.test(item))
  );
}

export async function loadParticipationMerkle(url: string): Promise<MerkleFile> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`failed to load participation tree: ${res.status}`);
  const raw: unknown = await res.json();
  if (!raw || typeof raw !== "object") throw new Error("invalid participation tree payload");
  const data = raw as Partial<MerkleFile>;
  if (
    typeof data.root !== "string" ||
    !BYTES32_RE.test(data.root) ||
    typeof data.poolWei !== "string" ||
    !DECIMAL_RE.test(data.poolWei) ||
    !Array.isArray(data.leaves) ||
    !data.leaves.every(isValidLeaf)
  ) {
    throw new Error("invalid participation tree metadata");
  }
  return data as MerkleFile;
}

export function participationTreeMatches(
  merkle: MerkleFile,
  expectedRoot: string,
  expectedPoolWei: bigint,
): boolean {
  return merkle.root.toLowerCase() === expectedRoot.toLowerCase()
    && BigInt(merkle.poolWei) === expectedPoolWei;
}
