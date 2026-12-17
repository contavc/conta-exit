import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { ADDRESSES } from "./contracts";
import { buildV4SwapExecuteArgs, tradesOnV4Pool, type PoolKey } from "./uniswap-v4";

const BRS_USDC_V4_KEY: PoolKey = {
  currency0: ADDRESSES.brs,
  currency1: ADDRESSES.usdc,
  fee: 200,
  tickSpacing: 1,
  hooks: zeroAddress,
};

describe("uniswap-v4", () => {
  it("matches valid BRS/USDC pool pair in both directions", () => {
    expect(tradesOnV4Pool(BRS_USDC_V4_KEY, ADDRESSES.brs, ADDRESSES.usdc)).toBe(true);
    expect(tradesOnV4Pool(BRS_USDC_V4_KEY, ADDRESSES.usdc, ADDRESSES.brs)).toBe(true);
    expect(tradesOnV4Pool(BRS_USDC_V4_KEY, ADDRESSES.brla, ADDRESSES.usdc)).toBe(false);
  });

  it("encodes Universal Router V4_SWAP command and exact-in single input", () => {
    const args = buildV4SwapExecuteArgs({
      key: BRS_USDC_V4_KEY,
      tokenIn: ADDRESSES.brs,
      tokenOut: ADDRESSES.usdc,
      amountIn: 97_500_000n,
      amountOutMinimum: 16_000_000n,
    });

    expect(args.commands).toBe("0x10");
    expect(args.inputs).toHaveLength(1);
    expect(args.inputs[0].startsWith("0x")).toBe(true);
    expect(args.inputs[0].length).toBeGreaterThan(200);
  });

  it("rejects mismatched pair or out-of-range uint128 amounts", () => {
    expect(() =>
      buildV4SwapExecuteArgs({
        key: BRS_USDC_V4_KEY,
        tokenIn: ADDRESSES.brla,
        tokenOut: ADDRESSES.usdc,
        amountIn: 100n,
        amountOutMinimum: 1n,
      }),
    ).toThrow();

    expect(() =>
      buildV4SwapExecuteArgs({
        key: BRS_USDC_V4_KEY,
        tokenIn: ADDRESSES.brs,
        tokenOut: ADDRESSES.usdc,
        amountIn: 0n,
        amountOutMinimum: 1n,
      }),
    ).toThrow();
  });
});
