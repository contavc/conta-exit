import { formatUnits, parseUnits } from "viem";

/**
 * Scale factor between 18-decimal cBRL and an N-decimal reserve token.
 * Matches `LibStablecoin.scale(decimals)` in conta-contracts.
 */
export function reserveScale(reserveDecimals: number): bigint {
  if (reserveDecimals < 0 || reserveDecimals > 18) {
    throw new Error(`Unsupported reserve decimals: ${reserveDecimals}`);
  }
  return 10n ** BigInt(18 - reserveDecimals);
}

/**
 * Floors a cBRL amount (18 decimals) to the nearest whole unit of the target
 * reserve token so `StablecoinFacet._redeem` never reverts with `BadPrecision`.
 */
export function alignContaInToReserveScale(contaIn: bigint, reserveDecimals: number): bigint {
  if (contaIn <= 0n) return 0n;
  const scale = reserveScale(reserveDecimals);
  return (contaIn / scale) * scale;
}

/**
 * Exact mirror of `StablecoinFacet.redeem` / `_redeem` arithmetic.
 * Fee remainder rounds down in favor of the redeemer, never the diamond.
 */
export function calculateRedeemBreakdown(
  rawContaIn: bigint,
  reserveDecimals: number,
  feeBps: number,
): {
  contaIn: bigint;
  totalReserveOut: bigint;
  feeReserveOut: bigint;
  netReserveOut: bigint;
} {
  const contaIn = alignContaInToReserveScale(rawContaIn, reserveDecimals);
  if (contaIn === 0n) {
    return { contaIn: 0n, totalReserveOut: 0n, feeReserveOut: 0n, netReserveOut: 0n };
  }
  const scale = reserveScale(reserveDecimals);
  const feeConta = (contaIn * BigInt(feeBps)) / 10_000n;
  const totalReserveOut = contaIn / scale;
  const feeReserveOut = feeConta / scale;
  const netReserveOut = totalReserveOut - feeReserveOut;
  return { contaIn, totalReserveOut, feeReserveOut, netReserveOut };
}

/**
 * Applies caller slippage tolerance in basis points (e.g. 100 = 1%).
 */
export function applySlippageBps(amount: bigint, slippageBps: number): bigint {
  if (amount <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(5_000, Math.floor(slippageBps)));
  const minOut = (amount * BigInt(10_000 - clamped)) / 10_000n;
  return minOut > 0n ? minOut : 1n;
}

/**
 * Parses a decimal human amount (accepting both `,` and `.` decimal separators)
 * into 18-decimal cBRL wei. Returns `null` if invalid or negative.
 */
export function parseAmountInput(raw: string, decimals = 18): bigint | null {
  const cleaned = raw.trim().replace(/,/g, ".");
  if (!cleaned) return 0n;
  if (!/^\d+(\.\d*)?$/.test(cleaned)) return null;
  try {
    return parseUnits(cleaned, decimals);
  } catch {
    return null;
  }
}

export function formatTokenAmount(
  amount: bigint,
  decimals: number,
  maxFractionDigits = 2,
): string {
  const str = formatUnits(amount, decimals);
  const [intPart, fracPart = ""] = str.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (maxFractionDigits <= 0) return grouped;
  const trimmed = fracPart.slice(0, maxFractionDigits).replace(/0+$/, "");
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

export function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
}

export function randomBytes32(): `0x${string}` {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  // Guarantee non-zero salt (contract rejects bytes32(0)).
  bytes[0] = bytes[0] || 1;
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
