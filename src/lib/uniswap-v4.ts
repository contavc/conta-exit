import { encodeAbiParameters, encodePacked, type Address, type Hex } from "viem";
import { sameAddress } from "./contracts";

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

const POOL_KEY_COMPONENTS = [
  { name: "currency0", type: "address" },
  { name: "currency1", type: "address" },
  { name: "fee", type: "uint24" },
  { name: "tickSpacing", type: "int24" },
  { name: "hooks", type: "address" },
] as const;

// Universal Router V4_SWAP command and v4-periphery action codes.
const V4_SWAP = 0x10;
const SWAP_EXACT_IN_SINGLE = 0x06;
const SETTLE_ALL = 0x0c;
const TAKE_ALL = 0x0f;

export function tradesOnV4Pool(key: PoolKey, tokenIn: Address, tokenOut: Address): boolean {
  return (
    (sameAddress(tokenIn, key.currency0) && sameAddress(tokenOut, key.currency1)) ||
    (sameAddress(tokenIn, key.currency1) && sameAddress(tokenOut, key.currency0))
  );
}

/**
 * Encodes Universal Router `(commands, inputs)` for a single-pool exact-input
 * Uniswap v4 swap (settled from the caller via Permit2).
 */
export function buildV4SwapExecuteArgs(params: {
  key: PoolKey;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOutMinimum: bigint;
}): { commands: Hex; inputs: Hex[] } {
  if (!tradesOnV4Pool(params.key, params.tokenIn, params.tokenOut)) {
    throw new Error("Tokens do not match the Uniswap v4 pool currencies");
  }
  if (params.amountIn <= 0n || params.amountIn >= 2n ** 128n) {
    throw new Error("Invalid Uniswap v4 input amount");
  }
  if (params.amountOutMinimum >= 2n ** 128n) {
    throw new Error("Invalid Uniswap v4 minimum output amount");
  }

  const zeroForOne = sameAddress(params.tokenIn, params.key.currency0);
  const actions = encodePacked(
    ["uint8", "uint8", "uint8"],
    [SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL],
  );
  const swap = encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "poolKey", type: "tuple", components: POOL_KEY_COMPONENTS },
          { name: "zeroForOne", type: "bool" },
          { name: "amountIn", type: "uint128" },
          { name: "amountOutMinimum", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    [
      {
        poolKey: params.key,
        zeroForOne,
        amountIn: params.amountIn,
        amountOutMinimum: params.amountOutMinimum,
        hookData: "0x",
      },
    ],
  );
  const settle = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    [params.tokenIn, params.amountIn],
  );
  const take = encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }],
    [params.tokenOut, params.amountOutMinimum],
  );
  const input = encodeAbiParameters(
    [{ type: "bytes" }, { type: "bytes[]" }],
    [actions, [swap, settle, take]],
  );

  return {
    commands: encodePacked(["uint8"], [V4_SWAP]),
    inputs: [input],
  };
}
