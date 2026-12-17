import { describe, expect, it } from "vitest";
import {
  alignContaInToReserveScale,
  applySlippageBps,
  calculateRedeemBreakdown,
  formatBps,
  formatTokenAmount,
  parseAmountInput,
} from "./math";

describe("conta-exit math", () => {
  it("aligns 18-decimal cBRL to 6-decimal BRS precision without dust", () => {
    expect(alignContaInToReserveScale(100_000_000_000_000_000_123n, 6)).toBe(
      100_000_000_000_000_000_000n,
    );
    expect(alignContaInToReserveScale(1_234_567_890_123_456_789n, 6)).toBe(
      1_234_567_000_000_000_000n,
    );
    expect(alignContaInToReserveScale(1_234_567_890_123_456_789n, 18)).toBe(
      1_234_567_890_123_456_789n,
    );
  });

  it("matches StablecoinFacet._redeem exact 1:1 accounting for 6-dec BRS and 18-dec BRLA", () => {
    const brs = calculateRedeemBreakdown(100n * 10n ** 18n, 6, 250);
    expect(brs.totalReserveOut).toBe(100_000_000n);
    expect(brs.feeReserveOut).toBe(2_500_000n);
    expect(brs.netReserveOut).toBe(97_500_000n);
    expect(brs.feeReserveOut + brs.netReserveOut).toBe(brs.totalReserveOut);

    const brla = calculateRedeemBreakdown(100n * 10n ** 18n, 18, 250);
    expect(brla.totalReserveOut).toBe(100n * 10n ** 18n);
    expect(brla.feeReserveOut).toBe(25n * 10n ** 17n);
    expect(brla.netReserveOut).toBe(975n * 10n ** 17n);
    expect(brla.feeReserveOut + brla.netReserveOut).toBe(brla.totalReserveOut);

    // Fee remainder rounds down in redeemer's favor (7.72 cBRL at 2.5% = 0.193 BRS fee, 7.527 net)
    const exact772 = calculateRedeemBreakdown(7_720_000_000_000_000_000n, 6, 250);
    expect(exact772.totalReserveOut).toBe(7_720_000n);
    expect(exact772.feeReserveOut).toBe(193_000n);
    expect(exact772.netReserveOut).toBe(7_527_000n);
  });

  it("applies slippage and parses comma or dot decimal inputs", () => {
    expect(applySlippageBps(10_000_000n, 100)).toBe(9_900_000n);
    expect(applySlippageBps(1n, 500)).toBe(1n);
    expect(parseAmountInput("12,50")).toBe(12_500_000_000_000_000_000n);
    expect(parseAmountInput("12.50")).toBe(12_500_000_000_000_000_000n);
    expect(parseAmountInput("-5")).toBeNull();
    expect(parseAmountInput("abc")).toBeNull();
  });

  it("formats token amounts and bps cleanly", () => {
    expect(formatTokenAmount(12_345_670_000n, 6, 4)).toBe("12,345.67");
    expect(formatTokenAmount(0n, 18, 2)).toBe("0");
    expect(formatBps(250)).toBe("2.50%");
    expect(formatBps(0)).toBe("0%");
  });
});
