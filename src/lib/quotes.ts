import { type Address, type Hex } from "viem";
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
  V4_QUOTER_ABI,
  sameAddress,
} from "./contracts";
import { calculateRedeemBreakdown, reserveScale } from "./math";
import { tradesOnV4Pool, type PoolKey } from "./uniswap-v4";

export type BasePublicClient = ReturnType<typeof makeBasePublicClient>;
export type DexVenue = "uniswap_v4" | "aero" | "aerodrome_brla";

export interface ReserveSnapshot {
  address: Address;
  symbol: string;
  decimals: number;
  enabled: boolean;
  diamondBalanceRaw: bigint;
  diamondBalanceCbrl: bigint;
  userBalanceRaw: bigint;
}

export interface AdmittedV4Pool {
  key: PoolKey;
  poolId: Hex;
}

export interface ProtocolSnapshot {
  cbrlAddress: Address;
  cbrlTotalSupply: bigint;
  totalLinkEscrow: bigint;
  totalLiabilitiesCbrl: bigint;
  totalBackingCbrl: bigint;
  selfServeFeeBps: number;
  stablecoinPaused: boolean;
  reserves: ReserveSnapshot[];
  brsV4Pool: AdmittedV4Pool | null;
  userCbrlBalance: bigint;
  userUsdcBalance: bigint;
  userEthBalance: bigint;
  userFrozen: boolean;
  redeemLiveOnChain: boolean | null;
}

export interface DexQuote {
  venue: DexVenue;
  amountOut: bigint;
  venueLabel: string;
  v4Key: PoolKey | null;
}

export interface UsdcQuoteResult {
  reserve: ReserveSnapshot;
  contaIn: bigint;
  /** Expected reserve token received in Step 1 (`Diamond.redeem`, net of 2.5% fee). */
  step1ReserveOut: bigint;
  /** Estimated USDC received in Step 2 (best on-chain Base DEX venue). */
  netUsdcOut: bigint;
  venue: DexVenue;
  venueLabel: string;
  v4Key: PoolKey | null;
}

export async function fetchProtocolSnapshot(
  client: BasePublicClient,
  account?: Address,
): Promise<ProtocolSnapshot> {
  const [cbrlAddress, selfServeFeeBps, stablecoinPaused, reserveAddresses, v4Raw] =
    await Promise.all([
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
      client
        .readContract({
          address: ADDRESSES.diamond,
          abi: DIAMOND_ABI,
          functionName: "reserveV4Pool",
          args: [ADDRESSES.brs],
        })
        .catch(() => null),
    ]);

  const brsV4Pool: AdmittedV4Pool | null =
    v4Raw && v4Raw[0] && tradesOnV4Pool(v4Raw[1], ADDRESSES.brs, ADDRESSES.usdc)
      ? { key: v4Raw[1], poolId: v4Raw[2] }
      : null;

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

  const [
    cbrlTotalSupply,
    totalLinkEscrow,
    userCbrlBalance,
    userUsdcBalance,
    userEthBalance,
    userFrozen,
  ] = await Promise.all([
    client.readContract({
      address: cbrlAddress,
      abi: CBRL_ABI,
      functionName: "totalSupply",
    }),
    client
      .readContract({
        address: ADDRESSES.diamond,
        abi: DIAMOND_ABI,
        functionName: "totalLinkEscrow",
      })
      .catch(() => 0n),
    account
      ? client.readContract({
          address: cbrlAddress,
          abi: CBRL_ABI,
          functionName: "balanceOf",
          args: [account],
        })
      : Promise.resolve(0n),
    account
      ? client.readContract({
          address: ADDRESSES.usdc,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [account],
        })
      : Promise.resolve(0n),
    account ? client.getBalance({ address: account }) : Promise.resolve(0n),
    account
      ? client.readContract({
          address: cbrlAddress,
          abi: CBRL_ABI,
          functionName: "frozen",
          args: [account],
        })
      : Promise.resolve(false),
  ]);

  const totalLiabilitiesCbrl = cbrlTotalSupply + totalLinkEscrow;
  const totalBackingCbrl = reserves.reduce((sum, r) => sum + r.diamondBalanceCbrl, 0n);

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
    cbrlTotalSupply,
    totalLinkEscrow,
    totalLiabilitiesCbrl,
    totalBackingCbrl,
    selfServeFeeBps: Number(selfServeFeeBps),
    stablecoinPaused,
    reserves,
    brsV4Pool,
    userCbrlBalance,
    userUsdcBalance,
    userEthBalance,
    userFrozen,
    redeemLiveOnChain,
  };
}

/**
 * Quotes how much USDC an amount of BRS or BRLA yields on Base DEX pools.
 * For BRS, compares BOTH Aero Slipstream and the Diamond-admitted Uniswap v4 pool
 * and returns whichever venue yields strictly more USDC.
 */
export async function quoteReserveToUsdc(
  client: BasePublicClient,
  reserveAddress: Address,
  amountIn: bigint,
  brsV4Key: PoolKey | null = null,
): Promise<DexQuote | null> {
  if (amountIn <= 0n) return null;

  if (sameAddress(reserveAddress, ADDRESSES.brs)) {
    const aeroPromise = client
      .readContract({
        address: ADDRESSES.aeroMetaQuoter,
        abi: AERO_METAQUOTER_ABI,
        functionName: "quoteExactInputSingleV3",
        args: [ADDRESSES.brsUsdcPool, ADDRESSES.brs, amountIn, 0n],
      })
      .then((res) => res[0])
      .catch(() => 0n);

    const v4Promise =
      brsV4Key && amountIn < 2n ** 128n && tradesOnV4Pool(brsV4Key, ADDRESSES.brs, ADDRESSES.usdc)
        ? client
            .readContract({
              address: ADDRESSES.uniswapV4Quoter,
              abi: V4_QUOTER_ABI,
              functionName: "quoteExactInputSingle",
              args: [
                {
                  poolKey: brsV4Key,
                  zeroForOne: sameAddress(ADDRESSES.brs, brsV4Key.currency0),
                  exactAmount: amountIn,
                  hookData: "0x",
                },
              ],
            })
            .then((res) => res[0])
            .catch(() => 0n)
        : Promise.resolve(0n);

    const [aeroOut, v4Out] = await Promise.all([aeroPromise, v4Promise]);
    if (v4Out > aeroOut && v4Out > 0n && brsV4Key) {
      return {
        venue: "uniswap_v4",
        amountOut: v4Out,
        venueLabel: `Uniswap v4 (BRS/USDC · ${(brsV4Key.fee / 10_000).toFixed(2)}%)`,
        v4Key: brsV4Key,
      };
    }
    if (aeroOut > 0n) {
      return {
        venue: "aero",
        amountOut: aeroOut,
        venueLabel: "Aero Slipstream (BRS/USDC)",
        v4Key: null,
      };
    }
    return null;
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
    return out > 0n
      ? {
          venue: "aerodrome_brla",
          amountOut: out,
          venueLabel: "Aerodrome Slipstream (BRLA/USDC)",
          v4Key: null,
        }
      : null;
  }

  return null;
}

/**
 * Computes the best permissionless cBRL -> USDC quote across enabled reserves
 * and all Base DEX venues (Uniswap v4 + Aero Slipstream for BRS, Aerodrome for BRLA).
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
      const breakdown = calculateRedeemBreakdown(
        rawContaIn,
        reserve.decimals,
        snapshot.selfServeFeeBps,
      );
      if (breakdown.contaIn === 0n || breakdown.netReserveOut === 0n) return null;
      const dex = await quoteReserveToUsdc(
        client,
        reserve.address,
        breakdown.netReserveOut,
        snapshot.brsV4Pool?.key ?? null,
      );
      if (!dex) return null;
      return {
        reserve,
        contaIn: breakdown.contaIn,
        step1ReserveOut: breakdown.netReserveOut,
        netUsdcOut: dex.amountOut,
        venue: dex.venue,
        venueLabel: dex.venueLabel,
        v4Key: dex.v4Key,
      };
    }),
  );

  const valid = candidates.filter((c): c is UsdcQuoteResult => c !== null);
  if (valid.length === 0) return null;
  valid.sort((a, b) => (b.netUsdcOut > a.netUsdcOut ? 1 : b.netUsdcOut < a.netUsdcOut ? -1 : 0));
  return valid[0];
}
