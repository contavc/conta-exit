import { type Address } from "viem";
import type { makeBasePublicClient } from "./wagmi";
import {
  ADDRESSES,
  AERO_METAQUOTER_ABI,
  CBRL_ABI,
  DIAMOND_ABI,
  ERC20_ABI,
  PAUSE_DOMAIN_STABLECOIN,
  SLIPSTREAM_QUOTER_ABI,
  TICK_SPACING,
  sameAddress,
} from "./contracts";
import { calculateRedeemBreakdown, reserveScale } from "./math";

export type BasePublicClient = ReturnType<typeof makeBasePublicClient>;

export interface ReserveSnapshot {
  address: Address;
  symbol: string;
  decimals: number;
  enabled: boolean;
  diamondBalanceRaw: bigint;
  diamondBalanceCbrl: bigint;
  userBalanceRaw: bigint;
}

export interface ProtocolSnapshot {
  cbrlAddress: Address;
  selfServeFeeBps: number;
  stablecoinPaused: boolean;
  reserves: ReserveSnapshot[];
  userCbrlBalance: bigint;
  userUsdcBalance: bigint;
  userEthBalance: bigint;
  userFrozen: boolean;
  redeemLiveOnChain: boolean | null;
}

export interface UsdcQuoteResult {
  reserve: ReserveSnapshot;
  contaIn: bigint;
  /** Expected reserve token received in Step 1 (`Diamond.redeem`, net of 2.5% fee). */
  step1ReserveOut: bigint;
  /** Estimated USDC received in Step 2 (direct Base DEX swap). */
  netUsdcOut: bigint;
  swapRouter: Address;
  tickSpacing: number;
  venueLabel: string;
}

export async function fetchProtocolSnapshot(
  client: BasePublicClient,
  account?: Address,
): Promise<ProtocolSnapshot> {
  const [cbrlAddress, selfServeFeeBps, stablecoinPaused, reserveAddresses] = await Promise.all([
    client.readContract({
      address: ADDRESSES.diamond,
      abi: DIAMOND_ABI,
      functionName: "contaBRL",
    }),
    client.readContract({
      address: ADDRESSES.diamond,
      abi: DIAMOND_ABI,
      functionName: "selfServeFeeBps",
    }),
    client.readContract({
      address: ADDRESSES.diamond,
      abi: DIAMOND_ABI,
      functionName: "isPaused",
      args: [PAUSE_DOMAIN_STABLECOIN],
    }),
    client.readContract({
      address: ADDRESSES.diamond,
      abi: DIAMOND_ABI,
      functionName: "reserveTokens",
    }),
  ]);

  const reserves = await Promise.all(
    reserveAddresses.map(async (token): Promise<ReserveSnapshot> => {
      const [info, diamondBalanceRaw, symbol, userBalanceRaw] = await Promise.all([
        client.readContract({
          address: ADDRESSES.diamond,
          abi: DIAMOND_ABI,
          functionName: "reserveTokenInfo",
          args: [token],
        }),
        client.readContract({
          address: ADDRESSES.diamond,
          abi: DIAMOND_ABI,
          functionName: "reserveBalanceOf",
          args: [token],
        }),
        client
          .readContract({
            address: token,
            abi: ERC20_ABI,
            functionName: "symbol",
          })
          .catch(() =>
            sameAddress(token, ADDRESSES.brs)
              ? "BRS"
              : sameAddress(token, ADDRESSES.brla)
                ? "BRLA"
                : token.slice(0, 8),
          ),
        account
          ? client.readContract({
              address: token,
              abi: ERC20_ABI,
              functionName: "balanceOf",
              args: [account],
            })
          : Promise.resolve(0n),
      ]);

      const decimals = Number(info[2]);
      return {
        address: token,
        symbol,
        decimals,
        enabled: info[0],
        diamondBalanceRaw,
        diamondBalanceCbrl: diamondBalanceRaw * reserveScale(decimals),
        userBalanceRaw,
      };
    }),
  );

  // Order BRS and BRLA first for predictable UX.
  reserves.sort((a, b) => {
    const rank = (r: ReserveSnapshot) =>
      sameAddress(r.address, ADDRESSES.brs)
        ? 0
        : sameAddress(r.address, ADDRESSES.brla)
          ? 1
          : 2;
    return rank(a) - rank(b);
  });

  const [userCbrlBalance, userUsdcBalance, userEthBalance, userFrozen] = account
    ? await Promise.all([
        client.readContract({
          address: cbrlAddress,
          abi: CBRL_ABI,
          functionName: "balanceOf",
          args: [account],
        }),
        client.readContract({
          address: ADDRESSES.usdc,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [account],
        }),
        client.getBalance({ address: account }),
        client.readContract({
          address: cbrlAddress,
          abi: CBRL_ABI,
          functionName: "frozen",
          args: [account],
        }),
      ])
    : [0n, 0n, 0n, false];

  // Probe whether `redeem(address,uint256,uint16)` is live on Base (vs still returning
  // WithdrawalQuoteRequired from the legacy stub).
  const probeReserve = reserves.find((r) => r.enabled)?.address ?? ADDRESSES.brs;
  let redeemLiveOnChain: boolean | null = null;
  try {
    await client.simulateContract({
      address: ADDRESSES.diamond,
      abi: DIAMOND_ABI,
      functionName: "redeem",
      args: [probeReserve, 0n, Number(selfServeFeeBps)],
      account: account ?? "0x000000000000000000000000000000000000dEaD",
    });
    redeemLiveOnChain = true;
  } catch (err) {
    const msg = String((err as { shortMessage?: string; message?: string })?.shortMessage ?? err);
    if (msg.includes("0xb622b35b") || msg.includes("WithdrawalQuoteRequired")) {
      redeemLiveOnChain = false;
    } else if (
      msg.includes("0x1f2a2005") ||
      msg.includes("ZeroAmount") ||
      msg.includes("DomainPaused")
    ) {
      redeemLiveOnChain = true;
    }
  }

  return {
    cbrlAddress,
    selfServeFeeBps: Number(selfServeFeeBps),
    stablecoinPaused,
    reserves,
    userCbrlBalance,
    userUsdcBalance,
    userEthBalance,
    userFrozen,
    redeemLiveOnChain,
  };
}

/**
 * Quotes how much USDC an amount of BRS or BRLA yields on Base DEX pools.
 */
export async function quoteReserveToUsdc(
  client: BasePublicClient,
  reserveAddress: Address,
  amountIn: bigint,
): Promise<{ amountOut: bigint; venueLabel: string } | null> {
  if (amountIn <= 0n) return null;

  if (sameAddress(reserveAddress, ADDRESSES.brs)) {
    const aeroOut = await client
      .readContract({
        address: ADDRESSES.aeroMetaQuoter,
        abi: AERO_METAQUOTER_ABI,
        functionName: "quoteExactInputSingleV3",
        args: [ADDRESSES.brsUsdcPool, ADDRESSES.brs, amountIn, 0n],
      })
      .then((res) => res[0])
      .catch(() => 0n);

    return aeroOut > 0n
      ? { amountOut: aeroOut, venueLabel: "Aero Slipstream (BRS/USDC)" }
      : null;
  }

  if (sameAddress(reserveAddress, ADDRESSES.brla)) {
    const out = await client
      .readContract({
        address: ADDRESSES.brlaQuoter,
        abi: SLIPSTREAM_QUOTER_ABI,
        functionName: "quoteExactInputSingle",
        args: [
          {
            tokenIn: ADDRESSES.brla,
            tokenOut: ADDRESSES.usdc,
            amountIn,
            tickSpacing: TICK_SPACING.brla,
            sqrtPriceLimitX96: 0n,
          },
        ],
      })
      .then((res) => res[0])
      .catch(() => 0n);
    return out > 0n ? { amountOut: out, venueLabel: "Aerodrome Slipstream (BRLA/USDC)" } : null;
  }

  return null;
}

/**
 * Computes the best permissionless cBRL -> USDC quote across enabled reserves
 * (`Diamond.redeem` -> Base DEX swap, no KYC required for any wallet).
 */
export async function quoteCbrlToUsdc(
  client: BasePublicClient,
  snapshot: ProtocolSnapshot,
  rawContaIn: bigint,
): Promise<UsdcQuoteResult | null> {
  if (rawContaIn <= 0n) return null;

  const eligible = snapshot.reserves.filter(
    (r) =>
      r.enabled &&
      (sameAddress(r.address, ADDRESSES.brs) || sameAddress(r.address, ADDRESSES.brla)) &&
      r.diamondBalanceCbrl >= rawContaIn,
  );

  const candidates = await Promise.all(
    eligible.map(async (reserve): Promise<UsdcQuoteResult | null> => {
      const swapRouter = sameAddress(reserve.address, ADDRESSES.brs)
        ? ADDRESSES.brsSwapRouter
        : ADDRESSES.brlaSwapRouter;
      const tickSpacing = sameAddress(reserve.address, ADDRESSES.brs)
        ? TICK_SPACING.brs
        : TICK_SPACING.brla;

      const breakdown = calculateRedeemBreakdown(
        rawContaIn,
        reserve.decimals,
        snapshot.selfServeFeeBps,
      );
      if (breakdown.contaIn === 0n || breakdown.netReserveOut === 0n) return null;
      const dex = await quoteReserveToUsdc(client, reserve.address, breakdown.netReserveOut);
      if (!dex) return null;
      return {
        reserve,
        contaIn: breakdown.contaIn,
        step1ReserveOut: breakdown.netReserveOut,
        netUsdcOut: dex.amountOut,
        swapRouter,
        tickSpacing,
        venueLabel: dex.venueLabel,
      };
    }),
  );

  const valid = candidates.filter((c): c is UsdcQuoteResult => c !== null);
  if (valid.length === 0) return null;
  valid.sort((a, b) => (b.netUsdcOut > a.netUsdcOut ? 1 : b.netUsdcOut < a.netUsdcOut ? -1 : 0));
  return valid[0];
}
