# Conta Exit

Open-source, 100% static client-side web interface to convert **ContaBRL (cBRL)** into its Base backing reserves (**BRS**, **BRLA**) or swap directly to **USDC** — with **zero dependency on Conta servers or APIs**.

Every read and transaction goes straight from your browser to a Base RPC endpoint and the verified on-chain contracts.

## Proof of Reserves

cBRL (ContaBRL) is an on-chain wrapper on Base over Brazilian real stablecoins backed 1:1 by BRL ([**BRS**](https://x.com/norafinancexyz) and [**BRLA**](https://x.com/aveniaio)), held 1:1 in the Conta Diamond contract:

- **BRS Proof of Reserves (Fact Finance / Nora)**: https://fact.finance/en/reserves/nora/?frame=true
- **BRLA Transparency & Proof of Reserves (BRLA Digital)**: https://brladigital.notion.site/BRLA-Transparency-Page-238ba143aa2f4338902ee91ebe50298a

## Fees

- **cBRL → any other crypto (BRS, BRLA, USDC)**: **2.5% protocol fee** enforced on-chain (`selfServeFeeBps`).
- **Pix from the Conta app**: **0% fee** — if you want Brazilian reais directly to a bank account, you can always send a Pix from [app.conta.vc](https://app.conta.vc) with zero fee (`10 cBRL → 10 BRL`).

## What you can do

1. **Redeem cBRL → BRS**: calls `Diamond.redeem(BRS, contaIn, selfServeFeeBps)` directly on Base.
2. **Redeem cBRL → BRLA**: calls `Diamond.redeem(BRLA, contaIn, selfServeFeeBps)` directly on Base.
3. **Swap cBRL → USDC**: compares live on-chain quotes across **Uniswap v4** (BRS/USDC), **Aero Slipstream** (BRS/USDC), and **Aerodrome Slipstream** (BRLA/USDC), then routes through whichever reserve and DEX venue returns more USDC (`Diamond.redeem` → direct swap via Uniswap Universal Router / Permit2 or Slipstream SwapRouter).

## Withdraw savings to cBRL

Connect the same Base wallet used in Conta. Withdrawals cost Base gas and carry no conversion fee. To convert the resulting cBRL, use the separate conversion tab.

- **Reserva** reads the deployed personal vault and its available balance from `matchBalances()`. The free portion uses `withdrawMatured` to protect pending Conta Match rewards. Withdrawing more requires reviewing and accepting the loss returned by `previewWithdraw` before calling `withdraw`.
- **Vaquinhas** (Vaquitas in Spanish, Kitties in English) lists the connected wallet’s active memberships automatically. Both tabs use the Diamond’s paginated `reservaAddresses(account, offset)` view when published. Until the directory is available, the personal tab checks `isSavingsVaultDeployed` and `savingsVaultOf`, and the shared tab scans `SharedReservaCreated` events from Base block 67,424,687 and checks current membership. The client checks registration and membership before showing the withdrawal form. Vault names are stored off-chain, so Conta Exit identifies vaults by address.
- A sole member receives cBRL immediately. With two members, either can request a payment to either member. The other has 72 hours to approve or decline. The requester can cancel a pending request. Approval pays the displayed recipient.

Conta Exit does not create vaults, accept deposits or manage membership.

## Using with an exported Conta private key

1. In the Conta app, go to **Account › Security › Private key** and export your Base wallet key.
2. Import that private key into any standard EVM wallet (e.g., MetaMask, Rabby, Frame).
3. Ensure the wallet has a small amount of ETH on Base (`~$0.05`) for gas.
4. Connect your wallet to Conta Exit (hosted or running locally) and convert your cBRL.

## Verified Base Mainnet Contracts (Chain ID 8453)

| Contract | Address / ID |
| --- | --- |
| Conta Diamond | `0xe9bC7BF4ed3D8a4Fc7644B700D25f42021a1a1D9` |
| ContaBRL (cBRL) | `0x37422aE25c0f54442381eEA8406812cbe1Ab8A62` |
| BRS Reserve | `0x0000006238e3C7797Ae71827da303560bae1B125` |
| BRLA Reserve | `0xfCB34c47f850f452C15EA1B84d51231C38A61783` |
| USDC (Base) | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| Uniswap v4 PoolManager | `0x498581fF718922c3f8e6A244956aF099B2652b2b` |
| Uniswap v4 BRS/USDC Pool ID (`fee: 200`, `tickSpacing: 1`, hookless) | `0xaacff735010ded8ab83c98222f50b9ad7241890a9d7eba67659bd364f2a018b9` |
| Uniswap v4 Quoter | `0x0d5e0F971ED27FBfF6c2837bf31316121532048D` |
| Uniswap Universal Router | `0x6fF5693b99212Da76ad316178A184AB56D299b43` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| Aero Slipstream BRS/USDC Pool (`tickSpacing: 10`) | `0xBbe79535ffAd210803fB50C7a5217555AC5461F2` |
| Aero Slipstream SwapRouter (BRS/USDC) | `0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418` |
| Aerodrome Slipstream BRLA/USDC Pool (`tickSpacing: 10`) | `0x1c33Aa5CC206eD3d9E29Fb136796a8815E48Af58` |
| Aerodrome Slipstream SwapRouter (BRLA/USDC) | `0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D` |

## Run locally

```sh
bun install
cp .env.example .env.local # optional: set VITE_BASE_RPC_URL to a custom Base RPC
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
