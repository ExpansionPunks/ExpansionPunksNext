import { createConfig, http } from "wagmi";
import { mainnet, sepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";

// RPC endpoints come from env so no key lives in source. Each falls back to
// the chain's public default when unset (fine for the content stage).
const sepoliaRpcUrl = process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL;
const mainnetRpcUrl = process.env.NEXT_PUBLIC_MAINNET_RPC_URL;

// eth_calls fired together are folded into one multicall (wagmi's default).
// JSON-RPC batching (`http(url, { batch: true })`) stays off: against Infura it
// resolved some reads to undefined and failed the wallet inventory in 2 of 3
// page loads (measured 2026-10-25), for a saving of a few HTTP requests.
export const walletConfig = createConfig({
  chains: [mainnet, sepolia],
  connectors: [injected()],
  ssr: true,
  transports: {
    [mainnet.id]: mainnetRpcUrl ? http(mainnetRpcUrl) : http(),
    [sepolia.id]: sepoliaRpcUrl ? http(sepoliaRpcUrl) : http(),
  },
});
