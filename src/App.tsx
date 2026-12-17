import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { formatUnits, type Address, type Hex } from "viem";
import {
  ADDRESSES,
  BASESCAN_URL,
  BASE_CHAIN_ID,
  BRLA_PROOF_URL,
  BRS_PROOF_URL,
  CONTA_APP_URL,
  DEFAULT_BASE_RPC,
  DIAMOND_ABI,
  ERC20_ABI,
  GITHUB_REPO_URL,
  PERMIT2_ABI,
  SLIPSTREAM_ROUTER_ABI,
  TICK_SPACING,
  UNIVERSAL_ROUTER_ABI,
  sameAddress,
} from "./lib/contracts";
import {
  applySlippageBps,
  calculateRedeemBreakdown,
  formatBps,
  formatTokenAmount,
  parseAmountInput,
} from "./lib/math";
import {
  fetchProtocolSnapshot,
  quoteCbrlToUsdc,
  quoteReserveToUsdc,
  type ReserveSnapshot,
} from "./lib/quotes";
import { buildV4SwapExecuteArgs } from "./lib/uniswap-v4";
import { makeBasePublicClient } from "./lib/wagmi";
import { translate, type DictKey, type Locale } from "./lib/i18n";

type OutputTab = "BRS" | "BRLA" | "USDC";
type TxPhase =
  | { state: "idle" }
  | { state: "signing"; label: string }
  | { state: "confirming"; label: string; hash: Hex }
  | { state: "done"; label: string; hash: Hex }
  | { state: "error"; message: string };

const SLIPPAGE_OPTIONS = [50, 100, 200] as const;

export function App() {
  const [locale, setLocale] = useState<Locale>("es");
  const [tab, setTab] = useState<OutputTab>("BRS");
  const [amountInput, setAmountInput] = useState("");
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [tx, setTx] = useState<TxPhase>({ state: "idle" });

  const t = (key: DictKey, vars?: Record<string, string>) => translate(locale, key, vars);

  const publicClient = useMemo(() => makeBasePublicClient(DEFAULT_BASE_RPC), []);
  const queryClient = useQueryClient();

  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connect, connectors, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const wrongNetwork = isConnected && chainId !== BASE_CHAIN_ID;

  const snapshotQuery = useQuery({
    queryKey: ["protocol-snapshot", address ?? "anon"],
    queryFn: () => fetchProtocolSnapshot(publicClient, address),
    refetchInterval: 20_000,
  });

  const snapshot = snapshotQuery.data;

  const brsReserve = snapshot?.reserves.find((r) => sameAddress(r.address, ADDRESSES.brs));
  const brlaReserve = snapshot?.reserves.find((r) => sameAddress(r.address, ADDRESSES.brla));

  const selectedReserve: ReserveSnapshot | undefined =
    tab === "BRS" ? brsReserve : tab === "BRLA" ? brlaReserve : undefined;

  const parsedInput = useMemo(() => parseAmountInput(amountInput, 18), [amountInput]);
  const rawContaIn = parsedInput ?? 0n;

  const redeemBreakdown = useMemo(() => {
    if (!snapshot || !selectedReserve || rawContaIn <= 0n) return null;
    return calculateRedeemBreakdown(rawContaIn, selectedReserve.decimals, snapshot.selfServeFeeBps);
  }, [snapshot, selectedReserve, rawContaIn]);

  const usdcQuoteQuery = useQuery({
    queryKey: [
      "usdc-quote",
      rawContaIn.toString(),
      snapshot?.selfServeFeeBps ?? 250,
      snapshot?.brsV4Pool?.poolId ?? "no-v4",
    ],
    enabled: Boolean(tab === "USDC" && snapshot && rawContaIn > 0n),
    queryFn: () => quoteCbrlToUsdc(publicClient, snapshot!, rawContaIn),
    staleTime: 10_000,
  });

  const usdcQuote = usdcQuoteQuery.data ?? null;

  const existingReserveForSwap = useMemo(() => {
    if (tab !== "USDC" || !snapshot) return null;
    if (brsReserve && brsReserve.userBalanceRaw > 0n) return brsReserve;
    if (brlaReserve && brlaReserve.userBalanceRaw > 0n) return brlaReserve;
    return null;
  }, [tab, snapshot, brsReserve, brlaReserve]);

  const existingSwapQuoteQuery = useQuery({
    queryKey: [
      "existing-reserve-usdc-quote",
      existingReserveForSwap?.address,
      existingReserveForSwap?.userBalanceRaw.toString(),
      snapshot?.brsV4Pool?.poolId ?? "no-v4",
    ],
    enabled: Boolean(existingReserveForSwap && existingReserveForSwap.userBalanceRaw > 0n),
    queryFn: () =>
      quoteReserveToUsdc(
        publicClient,
        existingReserveForSwap!.address,
        existingReserveForSwap!.userBalanceRaw,
        snapshot?.brsV4Pool?.key ?? null,
      ),
  });

  const existingSwapQuote = existingSwapQuoteQuery.data ?? null;

  const existingSpender: Address | null = useMemo(() => {
    if (!existingReserveForSwap) return null;
    if (existingSwapQuote?.venue === "uniswap_v4") return ADDRESSES.permit2;
    return sameAddress(existingReserveForSwap.address, ADDRESSES.brs)
      ? ADDRESSES.brsSwapRouter
      : ADDRESSES.brlaSwapRouter;
  }, [existingReserveForSwap, existingSwapQuote]);

  const existingAllowanceQuery = useQuery({
    queryKey: ["allowance", address, existingReserveForSwap?.address, existingSpender],
    enabled: Boolean(address && existingReserveForSwap && existingSpender),
    queryFn: () =>
      publicClient.readContract({
        address: existingReserveForSwap!.address,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [address!, existingSpender!],
      }),
  });

  const permit2AllowanceQuery = useQuery({
    queryKey: ["permit2-allowance", address, existingReserveForSwap?.address],
    enabled: Boolean(
      address && existingReserveForSwap && existingSwapQuote?.venue === "uniswap_v4",
    ),
    queryFn: () =>
      publicClient.readContract({
        address: ADDRESSES.permit2,
        abi: PERMIT2_ABI,
        functionName: "allowance",
        args: [address!, existingReserveForSwap!.address, ADDRESSES.universalRouter],
      }),
  });

  const needsErc20Approve =
    existingReserveForSwap !== null &&
    (existingAllowanceQuery.data ?? 0n) < existingReserveForSwap.userBalanceRaw;

  const needsPermit2Approve = useMemo(() => {
    if (!existingReserveForSwap || existingSwapQuote?.venue !== "uniswap_v4") return false;
    const p2 = permit2AllowanceQuery.data;
    if (!p2) return true;
    const nowSec = Math.floor(Date.now() / 1000);
    return p2[0] < existingReserveForSwap.userBalanceRaw || p2[1] <= nowSec + 60;
  }, [existingReserveForSwap, existingSwapQuote, permit2AllowanceQuery.data]);

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ["protocol-snapshot"] });
    await queryClient.invalidateQueries({ queryKey: ["allowance"] });
    await queryClient.invalidateQueries({ queryKey: ["permit2-allowance"] });
    await queryClient.invalidateQueries({ queryKey: ["usdc-quote"] });
    await queryClient.invalidateQueries({ queryKey: ["existing-reserve-usdc-quote"] });
  }

  async function runTx(label: string, send: () => Promise<Hex>) {
    setTx({ state: "signing", label });
    try {
      const hash = await send();
      setTx({ state: "confirming", label, hash });
      const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: 1 });
      if (receipt.status !== "success") {
        throw new Error("Transaction reverted on-chain.");
      }
      setTx({ state: "done", label, hash });
      await refreshAll();
    } catch (err) {
      const message =
        (err as { shortMessage?: string; message?: string })?.shortMessage ??
        (err as Error)?.message ??
        String(err);
      setTx({ state: "error", message });
    }
  }

  async function handleDirectRedeem(reserve: ReserveSnapshot, contaIn: bigint) {
    if (!snapshot) return;
    await runTx(t("redeemAction", { symbol: reserve.symbol }), () =>
      writeContractAsync({
        address: ADDRESSES.diamond,
        abi: DIAMOND_ABI,
        functionName: "redeem",
        args: [reserve.address, contaIn, snapshot.selfServeFeeBps],
        chainId: BASE_CHAIN_ID,
      }),
    );
  }

  async function handleSwapExistingReserveToUsdc(reserve: ReserveSnapshot) {
    if (!address) return;
    const amountIn = reserve.userBalanceRaw;
    if (amountIn <= 0n) return;

    const freshQuote = await quoteReserveToUsdc(
      publicClient,
      reserve.address,
      amountIn,
      snapshot?.brsV4Pool?.key ?? null,
    );
    if (!freshQuote) {
      setTx({ state: "error", message: t("noQuote") });
      return;
    }

    const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
    const minOut = applySlippageBps(freshQuote.amountOut, slippageBps);

    if (freshQuote.venue === "uniswap_v4" && freshQuote.v4Key) {
      const erc20Allowance = await publicClient.readContract({
        address: reserve.address,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [address, ADDRESSES.permit2],
      });
      if (erc20Allowance < amountIn) {
        await runTx(t("step2ApproveAction", { symbol: reserve.symbol }), () =>
          writeContractAsync({
            address: reserve.address,
            abi: ERC20_ABI,
            functionName: "approve",
            args: [ADDRESSES.permit2, amountIn],
            chainId: BASE_CHAIN_ID,
          }),
        );
        return;
      }

      const [p2Amount, p2Expiration] = await publicClient.readContract({
        address: ADDRESSES.permit2,
        abi: PERMIT2_ABI,
        functionName: "allowance",
        args: [address, reserve.address, ADDRESSES.universalRouter],
      });
      const nowSec = Math.floor(Date.now() / 1000);
      if (p2Amount < amountIn || p2Expiration <= nowSec + 60) {
        await runTx(t("step2ApprovePermit2Action"), () =>
          writeContractAsync({
            address: ADDRESSES.permit2,
            abi: PERMIT2_ABI,
            functionName: "approve",
            args: [reserve.address, ADDRESSES.universalRouter, amountIn, nowSec + 3600],
            chainId: BASE_CHAIN_ID,
          }),
        );
        return;
      }

      const { commands, inputs } = buildV4SwapExecuteArgs({
        key: freshQuote.v4Key,
        tokenIn: reserve.address,
        tokenOut: ADDRESSES.usdc,
        amountIn,
        amountOutMinimum: minOut,
      });
      await runTx(t("step2SwapAction", { symbol: reserve.symbol }), () =>
        writeContractAsync({
          address: ADDRESSES.universalRouter,
          abi: UNIVERSAL_ROUTER_ABI,
          functionName: "execute",
          args: [commands, inputs, deadline],
          chainId: BASE_CHAIN_ID,
        }),
      );
      return;
    }

    const isBrs = sameAddress(reserve.address, ADDRESSES.brs);
    const router = isBrs ? ADDRESSES.brsSwapRouter : ADDRESSES.brlaSwapRouter;
    const tickSpacing = isBrs ? TICK_SPACING.brs : TICK_SPACING.brla;

    const currentAllowance = await publicClient.readContract({
      address: reserve.address,
      abi: ERC20_ABI,
      functionName: "allowance",
      args: [address, router],
    });
    if (currentAllowance < amountIn) {
      await runTx(t("step2ApproveAction", { symbol: reserve.symbol }), () =>
        writeContractAsync({
          address: reserve.address,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [router, amountIn],
          chainId: BASE_CHAIN_ID,
        }),
      );
      return;
    }

    await runTx(t("step2SwapAction", { symbol: reserve.symbol }), () =>
      writeContractAsync({
        address: router,
        abi: SLIPSTREAM_ROUTER_ABI,
        functionName: "exactInputSingle",
        args: [
          {
            tokenIn: reserve.address,
            tokenOut: ADDRESSES.usdc,
            tickSpacing,
            recipient: address,
            deadline,
            amountIn,
            amountOutMinimum: minOut,
            sqrtPriceLimitX96: 0n,
          },
        ],
        chainId: BASE_CHAIN_ID,
      }),
    );
  }

  const insufficientBalance =
    isConnected && snapshot !== undefined && rawContaIn > snapshot.userCbrlBalance;
  const insufficientReserveLiquidity =
    selectedReserve !== undefined &&
    redeemBreakdown !== null &&
    redeemBreakdown.totalReserveOut > selectedReserve.diamondBalanceRaw;

  const busy = tx.state === "signing" || tx.state === "confirming";

  const canExecutePrimary =
    isConnected &&
    !wrongNetwork &&
    !busy &&
    snapshot !== undefined &&
    !snapshot.userFrozen &&
    !snapshot.stablecoinPaused &&
    rawContaIn > 0n &&
    !insufficientBalance &&
    (tab === "USDC"
      ? usdcQuote !== null
      : selectedReserve !== undefined &&
        selectedReserve.enabled &&
        redeemBreakdown !== null &&
        redeemBreakdown.netReserveOut > 0n &&
        !insufficientReserveLiquidity);

  const step2ButtonLabel = existingReserveForSwap
    ? needsErc20Approve
      ? t("step2ApproveAction", { symbol: existingReserveForSwap.symbol })
      : needsPermit2Approve
        ? t("step2ApprovePermit2Action")
        : t("step2SwapAction", { symbol: existingReserveForSwap.symbol })
    : "";

  const backingPct = useMemo(() => {
    if (!snapshot || snapshot.cbrlTotalSupply === 0n) return null;
    const ratio = (Number(snapshot.totalBackingCbrl) / Number(snapshot.cbrlTotalSupply)) * 100;
    return ratio.toFixed(1);
  }, [snapshot]);

  const brsSharePct = useMemo(() => {
    if (!snapshot || !brsReserve || snapshot.totalBackingCbrl === 0n) return 0;
    return Math.round((Number(brsReserve.diamondBalanceCbrl) / Number(snapshot.totalBackingCbrl)) * 100);
  }, [snapshot, brsReserve]);

  return (
    <div className="min-h-screen bg-cream px-4 py-8 text-ink sm:px-6 sm:py-12">
      <div className="mx-auto flex max-w-lg flex-col gap-6">
        {/* Clean minimal header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">{t("title")}</h1>
            <p className="mt-0.5 text-xs text-ink-3">{t("subtitle")}</p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:bg-cream-2 hover:text-ink"
            >
              <GitHubIcon />
              <span>{t("githubButton")}</span>
            </a>

            <div className="flex rounded-lg border border-line bg-surface p-0.5 text-[11px] font-semibold">
              {(["es", "pt", "en"] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={`rounded-md px-2 py-1 uppercase transition-colors ${
                    locale === loc ? "bg-petrol text-surface" : "text-ink-3 hover:text-ink"
                  }`}
                >
                  {loc}
                </button>
              ))}
            </div>

            {isConnected && address ? (
              wrongNetwork ? (
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => switchChain({ chainId: BASE_CHAIN_ID })}
                  className="min-h-[34px] rounded-lg bg-amber-bg px-3 text-xs font-semibold text-amber-ink"
                >
                  {t("switchToBase")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => disconnect()}
                  className="min-h-[34px] rounded-lg border border-line bg-surface px-2.5 font-mono text-xs text-ink hover:bg-cream-2"
                  title={t("disconnect")}
                >
                  {address.slice(0, 6)}…{address.slice(-4)}
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={connecting || connectors.length === 0}
                onClick={() => connect({ connector: connectors[0] })}
                className="min-h-[34px] rounded-lg bg-petrol px-3 text-xs font-semibold text-surface transition-colors hover:bg-petrol-ink disabled:opacity-60"
              >
                {t("connectWallet")}
              </button>
            )}
          </div>
        </header>

        {/* Conditional alerts only when active */}
        {wrongNetwork ? (
          <div className="rounded-xl bg-amber-bg px-4 py-2.5 text-xs font-medium text-amber-ink">
            {t("wrongNetwork")}
          </div>
        ) : null}
        {isConnected && snapshot && snapshot.userEthBalance === 0n ? (
          <div className="rounded-xl bg-amber-bg px-4 py-2.5 text-xs font-medium text-amber-ink">
            {t("noEthGas")}
          </div>
        ) : null}
        {isConnected && snapshot?.userFrozen ? (
          <div className="rounded-xl bg-danger-bg px-4 py-2.5 text-xs font-medium text-danger-ink">
            {t("frozenBanner")}
          </div>
        ) : null}
        {snapshot?.stablecoinPaused ? (
          <div className="rounded-xl bg-danger-bg px-4 py-2.5 text-xs font-medium text-danger-ink">
            {t("pausedBanner")}
          </div>
        ) : null}
        {snapshot?.redeemLiveOnChain === false ? (
          <div className="rounded-xl bg-amber-bg px-4 py-2.5 text-xs text-amber-ink">
            {t("upgradePendingBanner")}
          </div>
        ) : null}

        {/* Converter card */}
        <section className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 sm:p-6">
          <div className="grid grid-cols-3 gap-2">
            {(["BRS", "BRLA", "USDC"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setTab(item);
                  setTx({ state: "idle" });
                }}
                className={`min-h-[42px] rounded-xl border text-sm font-semibold transition-colors ${
                  tab === item
                    ? "border-petrol bg-petrol text-surface"
                    : "border-line bg-cream text-ink hover:bg-cream-2"
                }`}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-ink-3">
              <label htmlFor="cbrl-amount">{t("amountLabel")}</label>
              <span>
                {t("balanceLabel")}:{" "}
                <strong className="font-mono text-ink">
                  {snapshot ? formatTokenAmount(snapshot.userCbrlBalance, 18, 2) : "—"} cBRL
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2 rounded-2xl border border-line bg-cream px-4 py-3">
              <input
                id="cbrl-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full bg-transparent text-2xl font-semibold text-ink outline-none placeholder:text-ink-3/50"
              />
              <span className="text-sm font-semibold text-ink-2">cBRL</span>
              {isConnected && snapshot && snapshot.userCbrlBalance > 0n ? (
                <button
                  type="button"
                  onClick={() => setAmountInput(formatUnits(snapshot.userCbrlBalance, 18))}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-petrol hover:bg-cream-2"
                >
                  {t("max")}
                </button>
              ) : null}
            </div>
          </div>

          {/* Compact quote summary */}
          <div className="flex flex-col gap-2 rounded-2xl bg-cream px-4 py-3 text-xs">
            <Row
              label={t("protocolFee")}
              value={snapshot ? formatBps(snapshot.selfServeFeeBps) : "2.50%"}
            />

            {tab !== "USDC" && selectedReserve ? (
              <Row
                label={t("estimatedOut")}
                strong
                value={
                  redeemBreakdown && redeemBreakdown.netReserveOut > 0n
                    ? `${formatTokenAmount(redeemBreakdown.netReserveOut, selectedReserve.decimals, 4)} ${selectedReserve.symbol}`
                    : `0 ${selectedReserve.symbol}`
                }
              />
            ) : null}

            {tab === "USDC" ? (
              <>
                {rawContaIn > 0n && usdcQuoteQuery.isFetching ? (
                  <p className="text-ink-3">{t("loadingQuote")}</p>
                ) : usdcQuote ? (
                  <>
                    <Row
                      label={t("estimatedOut")}
                      strong
                      value={`${formatTokenAmount(usdcQuote.netUsdcOut, 6, 4)} USDC`}
                    />
                    <Row label={t("routeLabel")} value={usdcQuote.venueLabel} />
                  </>
                ) : rawContaIn > 0n ? (
                  <p className="text-danger-ink">{t("noQuote")}</p>
                ) : (
                  <Row label={t("estimatedOut")} value="0 USDC" />
                )}

                <div className="flex items-center justify-between border-t border-line/70 pt-2">
                  <span className="text-ink-3">{t("slippageLabel")}</span>
                  <div className="flex gap-1">
                    {SLIPPAGE_OPTIONS.map((bps) => (
                      <button
                        key={bps}
                        type="button"
                        onClick={() => setSlippageBps(bps)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          slippageBps === bps
                            ? "bg-petrol text-surface"
                            : "bg-surface text-ink-3 hover:text-ink"
                        }`}
                      >
                        {(bps / 100).toFixed(1)}%
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>

          {insufficientBalance ? (
            <p className="text-xs font-medium text-danger-ink">{t("insufficientBalance")}</p>
          ) : null}
          {insufficientReserveLiquidity ? (
            <p className="text-xs font-medium text-danger-ink">{t("insufficientLiquidity")}</p>
          ) : null}

          {!isConnected ? (
            <button
              type="button"
              disabled={connecting || connectors.length === 0}
              onClick={() => connect({ connector: connectors[0] })}
              className="min-h-[48px] w-full rounded-2xl bg-petrol px-4 text-sm font-semibold text-surface transition-colors hover:bg-petrol-ink disabled:opacity-60"
            >
              {t("connectWallet")}
            </button>
          ) : tab !== "USDC" && selectedReserve ? (
            <button
              type="button"
              disabled={!canExecutePrimary}
              onClick={() =>
                redeemBreakdown && void handleDirectRedeem(selectedReserve, redeemBreakdown.contaIn)
              }
              className="min-h-[48px] w-full rounded-2xl bg-petrol px-4 text-sm font-semibold text-surface transition-colors hover:bg-petrol-ink disabled:opacity-50"
            >
              {t("redeemAction", { symbol: selectedReserve.symbol })}
            </button>
          ) : (
            <button
              type="button"
              disabled={!canExecutePrimary}
              onClick={() => {
                if (!usdcQuote) return;
                void handleDirectRedeem(usdcQuote.reserve, usdcQuote.contaIn);
              }}
              className="min-h-[48px] w-full rounded-2xl bg-petrol px-4 text-sm font-semibold text-surface transition-colors hover:bg-petrol-ink disabled:opacity-50"
            >
              {t("step1RedeemAction", { symbol: usdcQuote?.reserve.symbol ?? "BRS" })}
            </button>
          )}

          {/* Step 2 only when user holds BRS/BRLA in USDC tab */}
          {isConnected && tab === "USDC" && existingReserveForSwap ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-line bg-cream-2 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <strong className="text-ink">
                  {t("existingReserveSwapTitle", {
                    symbol: existingReserveForSwap.symbol,
                    balance: formatTokenAmount(
                      existingReserveForSwap.userBalanceRaw,
                      existingReserveForSwap.decimals,
                      2,
                    ),
                  })}
                </strong>
                {existingSwapQuote ? (
                  <span className="font-mono text-ink-2">
                    ≈ {formatTokenAmount(existingSwapQuote.amountOut, 6, 4)} USDC
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                disabled={busy || wrongNetwork || !existingSwapQuote}
                onClick={() => void handleSwapExistingReserveToUsdc(existingReserveForSwap)}
                className="min-h-[42px] rounded-xl bg-ink px-4 text-xs font-semibold text-surface transition-colors hover:bg-ink-2 disabled:opacity-50"
              >
                {step2ButtonLabel}
              </button>
            </div>
          ) : null}

          {tx.state !== "idle" ? (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs ${
                tx.state === "error"
                  ? "bg-danger-bg text-danger-ink"
                  : tx.state === "done"
                    ? "bg-mint text-mint-ink"
                    : "bg-cream-2 text-ink-2"
              }`}
            >
              {tx.state === "signing" ? t("txPending") : null}
              {tx.state === "confirming" ? (
                <span>
                  {t("txConfirming")}{" "}
                  <a
                    href={`${BASESCAN_URL}/tx/${tx.hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {t("viewOnBasescan")}
                  </a>
                </span>
              ) : null}
              {tx.state === "done" ? (
                <span>
                  {t("txSuccess")} ·{" "}
                  <a
                    href={`${BASESCAN_URL}/tx/${tx.hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    {t("viewOnBasescan")} ↗
                  </a>
                </span>
              ) : null}
              {tx.state === "error" ? tx.message : null}
            </div>
          ) : null}

          {/* Clean 2.5% crypto vs 0% Pix footnote */}
          <p className="text-center text-xs leading-relaxed text-ink-3">
            {t("pixFootnotePrefix")}
            <a
              href={CONTA_APP_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-petrol underline underline-offset-2"
            >
              {t("pixFootnoteApp")}
            </a>
            {t("pixFootnoteSuffix")}
          </p>
        </section>

        {/* What is cBRL, live backing & proof of reserves */}
        <section className="flex flex-col gap-5 rounded-3xl border border-line bg-surface p-5 sm:p-6">
          <div>
            <h2 className="text-sm font-semibold text-ink">{t("aboutTitle")}</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-2">{t("aboutBody")}</p>
          </div>

          <div className="border-t border-line pt-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                {t("liquidityTitle")}
              </h3>
              {backingPct ? (
                <span className="rounded-full bg-mint px-2.5 py-0.5 text-[11px] font-semibold text-mint-ink">
                  {t("backedBadge", { pct: backingPct })}
                </span>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-cream p-3.5">
              <div>
                <span className="block text-[11px] text-ink-3">{t("supplyLabel")}</span>
                <strong className="mt-0.5 block font-mono text-base font-semibold text-ink">
                  {snapshot ? formatTokenAmount(snapshot.cbrlTotalSupply, 18, 2) : "—"}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-ink-3">{t("backingLabel")}</span>
                <strong className="mt-0.5 block font-mono text-base font-semibold text-ink">
                  {snapshot ? formatTokenAmount(snapshot.totalBackingCbrl, 18, 2) : "—"}
                </strong>
              </div>
            </div>

            {/* Reserve split bar */}
            {snapshot && snapshot.totalBackingCbrl > 0n ? (
              <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-cream-2">
                <div className="bg-petrol" style={{ width: `${brsSharePct}%` }} />
                <div className="bg-petrol/40" style={{ width: `${100 - brsSharePct}%` }} />
              </div>
            ) : null}

            {/* Live reserve balances + Proof of Reserves links */}
            <div className="mt-3 flex flex-col divide-y divide-line text-xs">
              {brsReserve ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-petrol" />
                    <span className="font-semibold text-ink">BRS</span>
                    <span className="font-mono text-ink-2">
                      {formatTokenAmount(brsReserve.diamondBalanceRaw, brsReserve.decimals, 2)}
                    </span>
                  </div>
                  <a
                    href={BRS_PROOF_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-petrol hover:underline"
                  >
                    {t("proofBrsLabel")} ↗
                  </a>
                </div>
              ) : null}

              {brlaReserve ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-petrol/40" />
                    <span className="font-semibold text-ink">BRLA</span>
                    <span className="font-mono text-ink-2">
                      {formatTokenAmount(brlaReserve.diamondBalanceRaw, brlaReserve.decimals, 2)}
                    </span>
                  </div>
                  <a
                    href={BRLA_PROOF_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-petrol hover:underline"
                  >
                    {t("proofBrlaLabel")} ↗
                  </a>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-3">
            <a
              href={`${BASESCAN_URL}/address/${ADDRESSES.diamond}`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-petrol hover:underline"
            >
              {t("verifyOnBasescan")} ↗
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-ink-2 hover:text-petrol hover:underline"
            >
              <GitHubIcon />
              <span>{t("viewSourceGithub")} ↗</span>
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-3">{label}</span>
      <span className={strong ? "font-mono text-sm font-semibold text-ink" : "font-mono text-ink-2"}>
        {value}
      </span>
    </div>
  );
}

function GitHubIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.05 11.05 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}
