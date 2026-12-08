# ExpansionPunks Next website

The source of the public site. Netlify builds it from this directory, as configured in `../../netlify.toml`.

```bash
npm ci
npm run dev      # http://localhost:3000
npm run lint
npm run build
```

`NEXT_PUBLIC_SITE_STAGE` sets how much of the app is live. `content` shows the collection and the project pages with no wallet. `testnet` turns on the wallet and migration against Sepolia. `mainnet` turns them on against Ethereum. The migration stays read-only unless every contract address, the RPC, and the Merkle URL for that stage are set and valid. A partial configuration falls back to read-only. `.env.example` lists every variable. No keys are committed.

The site is copied here from a private development repo by `scripts/public/stage-public-repo.py`. Edit it there. A direct change here is overwritten on the next publish.
