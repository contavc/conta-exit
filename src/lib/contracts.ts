import { parseAbi, type Address, type Hex } from "viem";

export const BASE_CHAIN_ID = 8453;
export const DEFAULT_BASE_RPC = "https://mainnet.base.org";
export const PUBLIC_BASE_RPCS = [
  DEFAULT_BASE_RPC,
  "https://base-rpc.publicnode.com",
  "https://base.drpc.org",
] as const;
export const BASESCAN_URL = "https://basescan.org";
export const CONTA_APP_URL = "https://app.conta.vc";
export const GITHUB_REPO_URL = "https://github.com/contavc/conta-exit";
export const BRS_PROOF_URL = "https://fact.finance/en/reserves/nora/?frame=true";
export const BRLA_PROOF_URL =
  "https://brladigital.notion.site/BRLA-Transparency-Page-238ba143aa2f4338902ee91ebe50298a";
export const BRS_SOCIAL_URL = "https://x.com/norafinancexyz";
export const BRLA_SOCIAL_URL = "https://x.com/aveniaio";

export const ADDRESSES = {
  diamond: "0xe9bC7BF4ed3D8a4Fc7644B700D25f42021a1a1D9" as Address,
  cbrl: "0x37422aE25c0f54442381eEA8406812cbe1Ab8A62" as Address,
  brs: "0x0000006238e3C7797Ae71827da303560bae1B125" as Address,
  brla: "0xfCB34c47f850f452C15EA1B84d51231C38A61783" as Address,
  usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,

  // Aero Slipstream (BRS/USDC) on Base
  brsSwapRouter: "0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418" as Address,
  brsUsdcPool: "0xBbe79535ffAd210803fB50C7a5217555AC5461F2" as Address,
  aeroMetaQuoter: "0x1dDfeC5058180C207F55BB77D95AcDd0d8227868" as Address,

  // Uniswap v4 (BRS/USDC) on Base
  uniswapV4PoolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b" as Address,
  uniswapV4Quoter: "0x0d5e0F971ED27FBfF6c2837bf31316121532048D" as Address,
  universalRouter: "0x6fF5693b99212Da76ad316178A184AB56D299b43" as Address,
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Address,

  // Aerodrome Slipstream (BRLA/USDC) on Base
  brlaSwapRouter: "0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D" as Address,
  brlaUsdcPool: "0x1c33Aa5CC206eD3d9E29Fb136796a8815E48Af58" as Address,
  brlaQuoter: "0x3d4C22254F86f64B7eC90ab8F7aeC1FBFD271c6C" as Address,
} as const;

/** Active BRS/USDC Uniswap v4 pool id admitted on the Conta Diamond (fee 200 pips, tickSpacing 1, hookless). */
export const BRS_V4_POOL_ID =
  "0xaacff735010ded8ab83c98222f50b9ad7241890a9d7eba67659bd364f2a018b9" as Hex;

export const TICK_SPACING = {
  brs: 10,
  brla: 10,
} as const;

export const PAUSE_DOMAIN_STABLECOIN =
  "0x535441424c45434f494e00000000000000000000000000000000000000000000" as const; // bytes32("STABLECOIN")

export const DIAMOND_ABI = parseAbi([
  "function contaBRL() view returns (address)",
  "function selfServeFeeBps() view returns (uint16)",
  "function reserveTokens() view returns (address[])",
  "function reserveTokenInfo(address token) view returns (bool enabled, bool added, uint8 decimals)",
  "function reserveBalanceOf(address token) view returns (uint256)",
  "function isPaused(bytes32 domain) view returns (bool)",
  "function totalLinkEscrow() view returns (uint256)",
  "function reserveV4Pool(address token) view returns (bool set, (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, bytes32 poolId)",
  "function redeem(address reserveToken, uint256 contaIn, uint16 maxFeeBps)",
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

export const PERMIT2_ABI = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

export const UNIVERSAL_ROUTER_ABI = parseAbi([
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
]);

export const V4_QUOTER_ABI = parseAbi([
  "function quoteExactInputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) view returns (uint256 amountOut, uint256 gasEstimate)",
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

export function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
