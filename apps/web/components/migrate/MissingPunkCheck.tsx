"use client";

import { useState, type FormEvent } from "react";
import { isAddressEqual, type Address } from "viem";
import { usePublicClient } from "wagmi";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/TextInput";
import { explorerAddressUrl } from "@/components/migrate/TxNotice";
import { shortAddress } from "@/lib/display-format";
import { activeMigrationContracts, legacyMigrationAbi, onchainMigrationAbi } from "@/lib/migration-contracts";

const DEAD: Address = "0x000000000000000000000000000000000000dEaD";

type Finding =
  | { kind: "here" }
  | { kind: "migrated"; owner: Address | null }
  | { kind: "contract"; owner: Address }
  | { kind: "elsewhere"; owner: Address }
  | { kind: "unknown" }
  | { kind: "failed" };

/**
 * Answers "why isn't my punk listed?". The usual reason is that a vault,
 * marketplace escrow or staking contract holds it. Only the wallet that owns a
 * legacy token can migrate it, so it has to come back here first.
 */
export function MissingPunkCheck({ owner }: { owner: Address }) {
  const publicClient = usePublicClient({ chainId: activeMigrationContracts.chainId });
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ id: number; finding: Finding } | null>(null);

  const id = Number(value);
  const valid = /^\d{5}$/.test(value) && id >= 10000 && id <= 19999;

  async function check(event: FormEvent) {
    event.preventDefault();
    const { legacy, current } = activeMigrationContracts;
    if (!valid || !publicClient || !legacy || !current) return;
    setChecking(true);
    try {
      const tokenId = BigInt(id);
      const [legacyOwner, migrated] = await Promise.all([
        publicClient
          .readContract({ address: legacy, abi: legacyMigrationAbi, functionName: "ownerOf", args: [tokenId] })
          .catch(() => null),
        publicClient.readContract({ address: current, abi: onchainMigrationAbi, functionName: "isMigrated", args: [tokenId] }),
      ]);

      let finding: Finding;
      if (migrated || (legacyOwner && isAddressEqual(legacyOwner, DEAD))) {
        finding = { kind: "migrated", owner: null };
      } else if (!legacyOwner) {
        finding = { kind: "unknown" };
      } else if (isAddressEqual(legacyOwner, owner)) {
        finding = { kind: "here" };
      } else {
        const code = await publicClient.getCode({ address: legacyOwner });
        const isContract = Boolean(code && code !== "0x" && !code.startsWith("0xef0100"));
        finding = isContract ? { kind: "contract", owner: legacyOwner } : { kind: "elsewhere", owner: legacyOwner };
      }
      setResult({ id, finding });
    } catch {
      setResult({ id, finding: { kind: "failed" } });
    } finally {
      setChecking(false);
    }
  }

  return (
    <details className="missing-punk" data-testid="missing-punk">
      <summary>Missing a punk?</summary>
      <form onSubmit={check}>
        <label htmlFor="missing-punk-id">Punk number</label>
        <div className="missing-punk-row">
          <TextInput
            id="missing-punk-id"
            className="num"
            inputMode="numeric"
            placeholder="12238"
            maxLength={5}
            value={value}
            onChange={(event) => setValue(event.target.value.replace(/\D/g, ""))}
          />
          <Button type="submit" disabled={!valid || checking}>
            {checking ? "Checking…" : "Check"}
          </Button>
        </div>
      </form>
      {result ? <p role="status">{describe(result.id, result.finding)}</p> : null}
    </details>
  );
}

function describe(id: number, finding: Finding) {
  const holder = (address: Address) => (
    <a href={explorerAddressUrl(address)} rel="noreferrer" target="_blank" className="mono">
      {shortAddress(address)}
    </a>
  );
  switch (finding.kind) {
    case "here":
      return <>#{id} is in this wallet. Refresh the page if it isn&apos;t listed.</>;
    case "migrated":
      return <>#{id} has already been migrated. Look for it under Onchain in the wallet that migrated it.</>;
    case "contract":
      return (
        <>
          #{id} is held by the contract {holder(finding.owner)}, usually a vault, escrow or staking
          contract. Withdraw it to this wallet first. Then it shows up here and can be migrated.
        </>
      );
    case "elsewhere":
      return <>#{id} belongs to another wallet, {holder(finding.owner)}. Connect that wallet to migrate it.</>;
    case "unknown":
      return <>#{id} has no owner on the legacy contract, so it can&apos;t be migrated.</>;
    case "failed":
      return <>Couldn&apos;t check #{id} just now. Try again in a moment.</>;
  }
}
