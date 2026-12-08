"use client";

import { useEffect, useState } from "react";
import { Ledger, type LedgerEntry } from "@/components/ui/Ledger";
import { GRID, TOKEN_MIN, formatCount } from "./catalogue";

type Shard = {
  contract: string;
  asOfBlock: number;
  asOfTime: number;
  addresses: string[];
  labels: Record<string, string>;
  /** [block, unix time, tx hash, from index, to index] per transfer, oldest first. */
  tokens: Record<string, [number, number, string, number, number][]>;
};

const NULL = "0x0000000000000000000000000000000000000000";
const DEAD = "0x000000000000000000000000000000000000dead";
const ETHERSCAN = "https://etherscan.io";

const date = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

export function asOfLine(block: number, time: number) {
  return `block ${formatCount(block)} (${date.format(new Date(time * 1000))})`;
}

function short(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function Holder({ address, labels }: { address: string; labels: Record<string, string> }) {
  const name = address === DEAD ? "the dead address" : labels[address];
  return (
    <a className="mono" href={`${ETHERSCAN}/address/${address}`} rel="noreferrer" target="_blank" title={address}>
      {name ? `${name} (${short(address)})` : short(address)}
    </a>
  );
}

/** Ownership of the legacy token, from mint to the snapshot block in the shard. */
export function Provenance({ tokenId }: { tokenId: number }) {
  const shardIndex = Math.floor((tokenId - TOKEN_MIN) / GRID);
  const [shard, setShard] = useState<Shard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/collection/provenance/${String(shardIndex).padStart(2, "0")}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json() as Promise<Shard>;
      })
      .then((value) => live && setShard(value))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [shardIndex]);

  if (failed) return <p className="secondary">The ownership record did not load. Reload the page to try again.</p>;
  if (!shard) return <p className="secondary">Loading the ownership record…</p>;

  const transfers = shard.tokens[String(tokenId)] ?? [];
  const as = asOfLine(shard.asOfBlock, shard.asOfTime);
  if (transfers.length === 0) {
    return <p>No transfers of #{tokenId} on the legacy contract up to {as}. It had not been minted by then.</p>;
  }

  const entries: LedgerEntry[] = transfers.map(([block, time, tx, from, to], index) => {
    const fromAddress = shard.addresses[from];
    const toAddress = shard.addresses[to];
    const holder = <Holder address={toAddress} labels={shard.labels} />;
    return {
      key: `${tx}-${index}`,
      when: date.format(new Date(time * 1000)),
      title:
        fromAddress === NULL ? <>Minted to {holder}</> : toAddress === DEAD ? <>Sent to {holder}</> : <>To {holder}</>,
      detail: (
        <>
          Block <span className="num">{formatCount(block)}</span>,{" "}
          <a className="mono" href={`${ETHERSCAN}/tx/${tx}`} rel="noreferrer" target="_blank">
            {short(tx)}
          </a>
        </>
      ),
    };
  });
  const last = shard.addresses[transfers[transfers.length - 1][4]];

  return (
    <div className="cat-provenance">
      <Ledger entries={entries} />
      <p className="secondary small">
        Held by <Holder address={last} labels={shard.labels} /> at {as}, read from the legacy contract{" "}
        <a className="mono" href={`${ETHERSCAN}/address/${shard.contract}`} rel="noreferrer" target="_blank">
          {short(shard.contract)}
        </a>
        . {transfers.length === 1 ? "One transfer" : `${formatCount(transfers.length)} transfers`} in all.
      </p>
    </div>
  );
}
