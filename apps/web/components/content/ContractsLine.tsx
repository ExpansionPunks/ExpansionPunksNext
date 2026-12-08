import type { Address } from "viem";
import { MAINNET_LEGACY_ADDRESS, stageConfig } from "@/lib/stage";
import styles from "./content.module.css";

const HISTORICAL_DEPLOYER: Address = "0x930b9Cc24c46C341803e5fEFb3590bDb4FF576a6";
const MAINNET_EXPLORER = "https://etherscan.io";

const short = (address: Address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

function AddressLink({ address, explorer, full = false }: { address: Address; explorer: string; full?: boolean }) {
  return (
    <a className={`mono ${styles.address}`} href={`${explorer}/address/${address}`} rel="noreferrer" target="_blank">
      {full ? address : short(address)}
    </a>
  );
}

/**
 * The deployed addresses, on a configured mainnet build only. Any other build
 * shows the pre-deployment line, so the page never lists non-mainnet contracts.
 */
export function ContractsLine() {
  const { stage, current, rewards, renderer } = stageConfig;
  const deployed =
    stage === "mainnet" && current && rewards && renderer
      ? [
          { label: "Token and migration", address: current.address },
          { label: "Rewards", address: rewards },
          { label: "Renderer", address: renderer },
        ]
      : null;

  const deployer = <AddressLink address={HISTORICAL_DEPLOYER} explorer={MAINNET_EXPLORER} />;
  const original = (
    <a href={`${MAINNET_EXPLORER}/address/${MAINNET_LEGACY_ADDRESS}`} rel="noreferrer" target="_blank">
      the legacy contract
    </a>
  );

  if (!deployed) {
    return (
      <p>
        The contract addresses appear here once they&apos;re deployed. {deployer} will deploy them. It is
        the address that deployed {original} on August 15, 2021.
      </p>
    );
  }

  return (
    <div>
      <p>
        {deployer} deployed these contracts. It is the address that deployed {original} on August 15,
        2021. The transactions went through the standard CREATE2 factory, so Etherscan lists that factory
        as the creator.
      </p>
      <ul>
        {deployed.map(({ label, address }) => (
          <li key={label}>
            {label}: <AddressLink address={address} explorer={MAINNET_EXPLORER} full />
          </li>
        ))}
      </ul>
    </div>
  );
}
