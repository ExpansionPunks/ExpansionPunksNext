/**
 * How long each kind of chain read stays fresh in the browser, and which query
 * keys a confirmed transaction refreshes.
 *
 * Everything that can change sits under CHAIN_STATE. After any confirmed
 * transaction, `refreshChainState` rereads all of it at once, so no caller has
 * to remember which hooks a transaction touched. Immutable reads sit under
 * IMMUTABLE and are never reread: the art, tokenURI and the published Merkle
 * tree cannot change once deployed.
 */
export const CHAIN_STATE = "xpunks";
export const IMMUTABLE = "xpunks-immutable";

type Policy = {
  staleTime: number;
  gcTime?: number;
  refetchOnWindowFocus?: boolean;
  refetchOnReconnect?: boolean;
};

export const readPolicy = {
  immutable: { staleTime: Infinity, gcTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false },
  // Funding, the reward clock and the pool totals. Shared by every page through one query.
  distributor: { staleTime: 5 * 60_000 },
  // One wallet's punks, approval and reward balances. Reread when the tab comes back after a minute, and after every transaction.
  wallet: { staleTime: 60_000 },
} as const satisfies Record<string, Policy>;

type Invalidator = { invalidateQueries: (filters: { queryKey: readonly unknown[] }) => Promise<void> };

export function refreshChainState(queryClient: Invalidator) {
  return queryClient.invalidateQueries({ queryKey: [CHAIN_STATE] });
}
