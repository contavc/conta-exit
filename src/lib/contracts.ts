import { parseAbi, type Address } from "viem";

export const BASE_CHAIN_ID = 8453;
export const DEFAULT_BASE_RPC = "https://mainnet.base.org";
export const BASESCAN_URL = "https://basescan.org";

export const ADDRESSES = {
  diamond: "0xe9bC7BF4ed3D8a4Fc7644B700D25f42021a1a1D9" as Address,
  cbrl: "0x37422aE25c0f54442381eEA8406812cbe1Ab8A62" as Address,
  brs: "0x0000006238e3C7797Ae71827da303560bae1B125" as Address,
  brla: "0xfCB34c47f850f452C15EA1B84d51231C38A61783" as Address,
  usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,

  // On-chain DEX venues on Base (zero Conta backend required)
  brsSwapRouter: "0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418" as Address,
  brsUsdcPool: "0xBbe79535ffAd210803fB50C7a5217555AC5461F2" as Address,
  aeroMetaQuoter: "0x1dDfeC5058180C207F55BB77D95AcDd0d8227868" as Address,

  brlaSwapRouter: "0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D" as Address,
  brlaUsdcPool: "0x1c33Aa5CC206eD3d9E29Fb136796a8815E48Af58" as Address,
  brlaQuoter: "0x3d4C22254F86f64B7eC90ab8F7aeC1FBFD271c6C" as Address,

  uniswapV4Quoter: "0x0d5e0F971ED27FBfF6c2837bf31316121532048D" as Address,
} as const;

export const TICK_SPACING = {
  brs: 10,
  brla: 10,
} as const;

export const PAUSE_DOMAIN_STABLECOIN =
  "0x535441424c45434f494e00000000000000000000000000000000000000000000" as const; // bytes32("STABLECOIN")
export const PAUSE_DOMAIN_FEES =
  "0x4645455300000000000000000000000000000000000000000000000000000000" as const; // bytes32("FEES")

export const DIAMOND_ABI = parseAbi([
  "function contaBRL() view returns (address)",
  "function selfServeFeeBps() view returns (uint16)",
  "function withdrawFeeBps() view returns (uint16)",
  "function isKycApproved(address account) view returns (bool)",
  "function reserveTokens() view returns (address[])",
  "function reserveTokenInfo(address token) view returns (bool enabled, bool added, uint8 decimals)",
  "function reserveBalanceOf(address token) view returns (uint256)",
  "function isPaused(bytes32 domain) view returns (bool)",
  "function cryptoReserveConfig() view returns (address token, address pool, int24 spacing, address router, bool paused)",
  "function reserveV4Pool(address token) view returns (bool set, (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, bytes32 poolId)",
  "function redeem(address reserveToken, uint256 contaIn, uint16 maxFeeBps)",
  "function withdrawWithFeeFromReserve(address reserveToken, uint256 contaIn, uint256 minGrossUsdcOut, uint256 deadline, bytes32 salt)",
]);

export const CBRL_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function frozen(address account) view returns (bool)",
  "function totalSupply() view returns (uint256)",
]);

export const ERC20_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

export const AERO_METAQUOTER_ABI = parseAbi([
  "function quoteExactInputSingleV3(address pool, address tokenIn, uint256 amountIn, uint160 sqrtPriceLimitX96) view returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed)",
]);

export const SLIPSTREAM_QUOTER_ABI = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "view",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "tickSpacing", type: "int24" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "sqrtPriceX96After", type: "uint160" },
      { name: "initializedTicksCrossed", type: "uint32" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export const SLIPSTREAM_ROUTER_ABI = [
  {
    type: "function",
    name: "exactInputSingle",
    stateMutability: "payable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "tickSpacing", type: "int24" },
          { name: "recipient", type: "address" },
          { name: "deadline", type: "uint256" },
          { name: "amountIn", type: "uint256" },
          { name: "amountOutMinimum", type: "uint256" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;

export const V4_QUOTER_ABI = parseAbi([
  "function quoteExactInputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) view returns (uint256 amountOut, uint256 gasEstimate)",
]);

export function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
