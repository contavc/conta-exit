# Conta Exit

Open-source, 100% static client-side web interface to convert **ContaBRL (cBRL)** into its Base backing reserves (**BRS**, **BRLA**) or swap directly to **USDC** — **no KYC required** and **zero dependency on Conta servers or APIs**.

Every read and transaction goes straight from your browser to a Base RPC endpoint and the verified on-chain contracts.

## Fees

- **cBRL → any other crypto (BRS, BRLA, USDC)**: **2.5% protocol fee** enforced on-chain (`selfServeFeeBps`).
- **Pix from the Conta app**: **0% fee** — if you want Brazilian reais directly to a bank account, you can always send a Pix from [app.conta.vc](https://app.conta.vc) with zero fee (`10 cBRL → 10 BRL`).

## What you can do (no KYC required)

1. **Redeem cBRL → BRS**: calls `Diamond.redeem(BRS, contaIn, selfServeFeeBps)` directly on Base.
2. **Redeem cBRL → BRLA**: calls `Diamond.redeem(BRLA, contaIn, selfServeFeeBps)` directly on Base.
3. **Swap cBRL → USDC**: permissionless 2-step flow directly on Base (`Diamond.redeem` into BRS/BRLA → direct on-chain swap on Aero / Aerodrome Slipstream into USDC).

## Using with an exported Conta private key

1. In the Conta app, go to **Account › Security › Private key** and export your Base wallet key.
2. Import that private key into any standard EVM wallet (e.g., MetaMask, Rabby, Frame).
3. Ensure the wallet has a small amount of ETH on Base (`~$0.05`) for gas.
4. Connect your wallet to Conta Exit (hosted or running locally) and convert your cBRL.

## Verified Base Mainnet Contracts (Chain ID 8453)

| Contract | Address |
| --- | --- |
| Conta Diamond | `0xe9bC7BF4ed3D8a4Fc7644B700D25f42021a1a1D9` |
| ContaBRL (cBRL) | `0x37422aE25c0f54442381eEA8406812cbe1Ab8A62` |
| BRS Reserve | `0x0000006238e3C7797Ae71827da303560bae1B125` |
| BRLA Reserve | `0xfCB34c47f850f452C15EA1B84d51231C38A61783` |
| USDC (Base) | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Aero Slipstream SwapRouter (BRS/USDC) | `0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418` |
| Aerodrome Slipstream SwapRouter (BRLA/USDC) | `0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D` |

## Run locally

```sh
bun install
bun run dev
```

## Build static bundle & test

```sh
bun run typecheck
bun run test
bun run build
```

The built `dist/` folder is completely static and can be hosted on GitHub Pages, Cloudflare Pages, Vercel, IPFS, or opened locally.

## License

MIT
