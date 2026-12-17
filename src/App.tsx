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
  DEFAULT_BASE_RPC,
  DIAMOND_ABI,
  ERC20_ABI,
  SLIPSTREAM_ROUTER_ABI,
  TICK_SPACING,
  sameAddress,
} from "./lib/contracts";
import {
  applySlippageBps,
  calculateRedeemBreakdown,
  formatBps,
  formatTokenAmount,
  parseAmountInput,
  randomBytes32,
} from "./lib/math";
import {
  fetchProtocolSnapshot,
  quoteCbrlToUsdc,
  quoteReserveToUsdc,
  type ReserveSnapshot,
} from "./lib/quotes";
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

export function App({
  rpcUrl,
  onRpcChange,
}: {
  rpcUrl: string;
  onRpcChange: (next: string) => void;
}) {
  const [locale, setLocale] = useState<Locale>("es");
  const [tab, setTab] = useState<OutputTab>("BRS");
  const [amountInput, setAmountInput] = useState("");
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [rpcDraft, setRpcDraft] = useState(rpcUrl);
  const [tx, setTx] = useState<TxPhase>({ state: "idle" });

  const t = (key: DictKey, vars?: Record<string, string>) => translate(locale, key, vars);

  const publicClient = useMemo(() => makeBasePublicClient(rpcUrl), [rpcUrl]);
  const queryClient = useQueryClient();

  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connect, connectors, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();

  const wrongNetwork = isConnected && chainId !== BASE_CHAIN_ID;

  const snapshotQuery = useQuery({
    queryKey: ["protocol-snapshot", rpcUrl, address ?? "anon"],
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
      rpcUrl,
      rawContaIn.toString(),
      snapshot?.userKycApproved ?? false,
      snapshot?.selfServeFeeBps ?? 250,
    ],
    enabled: Boolean(tab === "USDC" && snapshot && rawContaIn > 0n),
    queryFn: () => quoteCbrlToUsdc(publicClient, snapshot!, rawContaIn, true),
    staleTime: 10_000,
  });

  const usdcQuote = usdcQuoteQuery.data ?? null;

  // Check if user already holds BRS or BRLA in their wallet (e.g., after Step 1 of 2-step USDC exit)
  const existingReserveForSwap = useMemo(() => {
    if (tab !== "USDC" || !snapshot) return null;
    if (brsReserve && brsReserve.userBalanceRaw > 0n) return brsReserve;
    if (brlaReserve && brlaReserve.userBalanceRaw > 0n) return brlaReserve;
    return null;
  }, [tab, snapshot, brsReserve, brlaReserve]);

  const existingReserveRouter = existingReserveForSwap
    ? sameAddress(existingReserveForSwap.address, ADDRESSES.brs)
      ? ADDRESSES.brsSwapRouter
      : ADDRESSES.brlaSwapRouter
    : null;

  const existingAllowanceQuery = useQuery({
    queryKey: [
      "allowance",
      rpcUrl,
      address,
      existingReserveForSwap?.address,
      existingReserveRouter,
    ],
    enabled: Boolean(address && existingReserveForSwap && existingReserveRouter),
    queryFn: () =>
      publicClient.readContract({
        address: existingReserveForSwap!.address,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [address!, existingReserveRouter!],
      }),
  });

  const existingSwapQuoteQuery = useQuery({
    queryKey: [
      "existing-reserve-usdc-quote",
      rpcUrl,
      existingReserveForSwap?.address,
      existingReserveForSwap?.userBalanceRaw.toString(),
    ],
    enabled: Boolean(existingReserveForSwap && existingReserveForSwap.userBalanceRaw > 0n),
    queryFn: () =>
      quoteReserveToUsdc(
        publicClient,
        existingReserveForSwap!.address,
        existingReserveForSwap!.userBalanceRaw,
        false,
      ),
  });

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ["protocol-snapshot"] });
    await queryClient.invalidateQueries({ queryKey: ["allowance"] });
    await queryClient.invalidateQueries({ queryKey: ["usdc-quote"] });
  }

  async function runTx(label: string, send: () => Promise<Hex>) {
    setTx({ state: "signing", label });
    try {
      const hash = await send();
      setTx({ state: "confirming", label, hash });
      // Accept first mined receipt on Base (no confirmation wait beyond 1st inclusion).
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

  async function handleAtomicUsdcSwap() {
    if (!usdcQuote || usdcQuote.mode !== "atomic_diamond") return;
    const minGross = applySlippageBps(usdcQuote.grossUsdcOut, slippageBps);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
    const salt = randomBytes32();
    await runTx(t("atomicUsdcAction"), () =>
      writeContractAsync({
        address: ADDRESSES.diamond,
        abi: DIAMOND_ABI,
        functionName: "withdrawWithFeeFromReserve",
        args: [usdcQuote.reserve.address, usdcQuote.contaIn, minGross, deadline, salt],
        chainId: BASE_CHAIN_ID,
      }),
    );
  }

  async function handleSwapExistingReserveToUsdc(reserve: ReserveSnapshot) {
    if (!address) return;
    const isBrs = sameAddress(reserve.address, ADDRESSES.brs);
    const router = isBrs ? ADDRESSES.brsSwapRouter : ADDRESSES.brlaSwapRouter;
    const tickSpacing = isBrs ? TICK_SPACING.brs : TICK_SPACING.brla;
    const amountIn = reserve.userBalanceRaw;
    if (amountIn <= 0n) return;

    const currentAllowance = existingAllowanceQuery.data ?? 0n;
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

    const freshQuote = await quoteReserveToUsdc(publicClient, reserve.address, amountIn, false);
    if (!freshQuote) {
      setTx({ state: "error", message: t("noQuote") });
      return;
    }
    const minOut = applySlippageBps(freshQuote.amountOut, slippageBps);
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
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

  return (
    <div className="min-h-screen bg-cream px-4 py-8 text-ink sm:px-6">
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="inline-flex w-fit items-center rounded-full bg-mint px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-mint-ink">
              {t("badge")}
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{t("title")}</h1>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs font-medium">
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
              <div className="flex items-center gap-2">
                {wrongNetwork ? (
                  <button
                    type="button"
                    disabled={switching}
                    onClick={() => switchChain({ chainId: BASE_CHAIN_ID })}
                    className="rounded-xl bg-amber-bg px-3 py-2 text-xs font-semibold text-amber-ink"
                  >
                    {t("switchToBase")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => disconnect()}
                  className="rounded-xl border border-line bg-surface px-3 py-2 font-mono text-xs text-ink hover:bg-cream-2"
                >
                  {address.slice(0, 6)}…{address.slice(-4)} · {t("disconnect")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={connecting || connectors.length === 0}
                onClick={() => connect({ connector: connectors[0] })}
                className="rounded-xl bg-petrol px-4 py-2 text-sm font-medium text-surface transition-colors hover:bg-petrol-ink disabled:opacity-60"
              >
                {t("connectWallet")}
              </button>
            )}
          </div>
        </header>

        <p className="text-sm leading-relaxed text-ink-2">{t("subtitle")}</p>

        {/* Self-custody tip */}
        <div className="rounded-2xl border border-line bg-cream-2 px-4 py-3 text-xs leading-relaxed text-ink-2">
          {t("selfCustodyTip")}
        </div>

        {/* Status warnings */}
        {wrongNetwork ? (
          <div className="rounded-2xl bg-amber-bg px-4 py-3 text-xs font-medium text-amber-ink">
            {t("wrongNetwork")}
          </div>
        ) : null}
        {isConnected && snapshot && snapshot.userEthBalance === 0n ? (
          <div className="rounded-2xl bg-amber-bg px-4 py-3 text-xs font-medium text-amber-ink">
            {t("noEthGas")}
          </div>
        ) : null}
        {isConnected && snapshot?.userFrozen ? (
          <div className="rounded-2xl bg-danger-bg px-4 py-3 text-xs font-medium text-danger-ink">
            {t("frozenBanner")}
          </div>
        ) : null}
        {snapshot?.stablecoinPaused ? (
          <div className="rounded-2xl bg-danger-bg px-4 py-3 text-xs font-medium text-danger-ink">
            {t("pausedBanner")}
          </div>
        ) : null}
        {snapshot?.redeemLiveOnChain === false ? (
          <div className="rounded-2xl bg-amber-bg px-4 py-3 text-xs leading-relaxed text-amber-ink">
            {t("upgradePendingBanner")}
          </div>
        ) : null}

        {/* Main converter card */}
        <section className="flex flex-col gap-4 rounded-3xl border border-line bg-surface p-5 shadow-xs sm:p-6">
          {/* Output selector */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-3">
              {t("outputLabel")}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(["BRS", "BRLA", "USDC"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setTab(item);
                    setTx({ state: "idle" });
                  }}
                  className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-colors ${
                    tab === item
                      ? "border-petrol bg-petrol text-surface"
                      : "border-line bg-cream text-ink hover:bg-cream-2"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Amount input */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-ink-3">
              <label htmlFor="cbrl-amount" className="font-semibold uppercase tracking-wide">
                {t("amountLabel")}
              </label>
              <span>
                {t("balanceLabel")}:{" "}
                <strong className="font-mono text-ink">
                  {snapshot ? formatTokenAmount(snapshot.userCbrlBalance, 18, 4) : "—"} cBRL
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
                className="w-full bg-transparent text-2xl font-semibold text-ink outline-none placeholder:text-ink-3/60"
              />
              <span className="text-sm font-semibold text-ink-2">cBRL</span>
              {isConnected && snapshot && snapshot.userCbrlBalance > 0n ? (
                <button
                  type="button"
                  onClick={() => setAmountInput(formatUnits(snapshot.userCbrlBalance, 18))}
                  className="rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold text-petrol border border-line hover:bg-cream-2"
                >
                  {t("max")}
                </button>
              ) : null}
            </div>
          </div>

          {/* Slippage controls for USDC */}
          {tab === "USDC" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-ink-3">{t("slippageLabel")}</span>
              <div className="flex items-center gap-1.5">
                {SLIPPAGE_OPTIONS.map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    onClick={() => setSlippageBps(bps)}
                    className={`rounded-lg border px-2.5 py-1 font-medium ${
                      slippageBps === bps
                        ? "border-petrol bg-petrol text-surface"
                        : "border-line bg-cream text-ink-2 hover:bg-cream-2"
                    }`}
                  >
                    {(bps / 100).toFixed(1)}%
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Quote / breakdown box */}
          <div className="flex flex-col gap-2 rounded-2xl bg-cream p-4 text-xs">
            {tab !== "USDC" && selectedReserve ? (
              <>
                <Row
                  label={t("protocolFee")}
                  value={snapshot ? formatBps(snapshot.selfServeFeeBps) : "—"}
                />
                <Row
                  label={t("estimatedOut")}
                  strong
                  value={
                    redeemBreakdown && redeemBreakdown.netReserveOut > 0n
                      ? `${formatTokenAmount(redeemBreakdown.netReserveOut, selectedReserve.decimals, 6)} ${selectedReserve.symbol}`
                      : `0 ${selectedReserve.symbol}`
                  }
                />
                <Row
                  label={t("reserveLiquidity")}
                  value={`${formatTokenAmount(selectedReserve.diamondBalanceRaw, selectedReserve.decimals, 2)} ${selectedReserve.symbol}`}
                />
                <Row label={t("routeLabel")} value={`Diamond.redeem(${selectedReserve.symbol})`} />
              </>
            ) : null}

            {tab === "USDC" ? (
              <>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-ink-3">{t("routeLabel")}</span>
                  <span className="rounded-full bg-mint px-2.5 py-0.5 text-[11px] font-semibold text-mint-ink">
                    {snapshot?.userKycApproved ? t("kycAtomicBadge") : t("twoStepBadge")}
                  </span>
                </div>
                {rawContaIn > 0n && usdcQuoteQuery.isFetching ? (
                  <p className="text-ink-3">{t("loadingQuote")}</p>
                ) : usdcQuote ? (
                  <>
                    <Row
                      label={t("protocolFee")}
                      value={formatBps(
                        usdcQuote.mode === "atomic_diamond"
                          ? (snapshot?.withdrawFeeBps ?? 250)
                          : (snapshot?.selfServeFeeBps ?? 250),
                      )}
                    />
                    <Row
                      label={t("estimatedOut")}
                      strong
                      value={`${formatTokenAmount(usdcQuote.netUsdcOut, 6, 4)} USDC`}
                    />
                    <Row
                      label="DEX"
                      value={`${usdcQuote.venueLabel} (via ${usdcQuote.reserve.symbol})`}
                    />
                  </>
                ) : rawContaIn > 0n ? (
                  <p className="text-danger-ink">{t("noQuote")}</p>
                ) : (
                  <Row label={t("estimatedOut")} value="0 USDC" />
                )}
              </>
            ) : null}
          </div>

          {insufficientBalance ? (
            <p className="text-xs font-medium text-danger-ink">{t("insufficientBalance")}</p>
          ) : null}
          {insufficientReserveLiquidity ? (
            <p className="text-xs font-medium text-danger-ink">{t("insufficientLiquidity")}</p>
          ) : null}

          {/* Primary CTA */}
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
                if (usdcQuote.mode === "atomic_diamond") {
                  void handleAtomicUsdcSwap();
                } else {
                  void handleDirectRedeem(usdcQuote.reserve, usdcQuote.contaIn);
                }
              }}
              className="min-h-[48px] w-full rounded-2xl bg-petrol px-4 text-sm font-semibold text-surface transition-colors hover:bg-petrol-ink disabled:opacity-50"
            >
              {usdcQuote?.mode === "atomic_diamond"
                ? t("atomicUsdcAction")
                : t("step1RedeemAction", { symbol: usdcQuote?.reserve.symbol ?? "BRS" })}
            </button>
          )}

          {/* Step 2 / Existing reserve direct DEX swap box (for non-KYC 2-step USDC flow) */}
          {isConnected && tab === "USDC" && existingReserveForSwap ? (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-line bg-cream-2 p-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold text-ink">
                  {t("existingReserveSwapTitle", { symbol: existingReserveForSwap.symbol })}
                </span>
                <span className="text-xs text-ink-2">
                  {t("existingReserveSwapCopy", {
                    symbol: existingReserveForSwap.symbol,
                    balance: formatTokenAmount(
                      existingReserveForSwap.userBalanceRaw,
                      existingReserveForSwap.decimals,
                      4,
                    ),
                  })}
                  {existingSwapQuoteQuery.data
                    ? ` ≈ ${formatTokenAmount(existingSwapQuoteQuery.data.amountOut, 6, 4)} USDC`
                    : ""}
                </span>
              </div>
              <button
                type="button"
                disabled={busy || wrongNetwork}
                onClick={() => void handleSwapExistingReserveToUsdc(existingReserveForSwap)}
                className="min-h-[44px] rounded-xl bg-ink px-4 text-xs font-semibold text-surface transition-colors hover:bg-ink-2 disabled:opacity-50"
              >
                {(existingAllowanceQuery.data ?? 0n) < existingReserveForSwap.userBalanceRaw
                  ? t("step2ApproveAction", { symbol: existingReserveForSwap.symbol })
                  : t("step2SwapAction", { symbol: existingReserveForSwap.symbol })}
              </button>
            </div>
          ) : null}

          {/* Transaction feedback */}
          {tx.state !== "idle" ? (
            <div
              className={`rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                tx.state === "error"
                  ? "bg-danger-bg text-danger-ink"
                  : tx.state === "done"
                    ? "bg-mint text-mint-ink"
                    : "bg-cream-2 text-ink-2"
              }`}
            >
              {tx.state === "signing" ? <p>{t("txPending")}</p> : null}
              {tx.state === "confirming" ? (
                <p>
                  {t("txConfirming")}{" "}
                  <a
                    href={`${BASESCAN_URL}/tx/${tx.hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {t("viewOnBasescan")}
                  </a>
                </p>
              ) : null}
              {tx.state === "done" ? (
                <p>
                  {t("txSuccess")}:{" "}
                  <a
                    href={`${BASESCAN_URL}/tx/${tx.hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    {t("viewOnBasescan")} ↗
                  </a>
                </p>
              ) : null}
              {tx.state === "error" ? <p>{tx.message}</p> : null}
            </div>
          ) : null}
        </section>

        {/* Live Diamond Reserves & Contract Verification */}
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-4 text-xs">
            <h2 className="font-semibold uppercase tracking-wide text-ink-3">
              {t("reservesTitle")}
            </h2>
            {snapshot ? (
              snapshot.reserves.map((r) => (
                <div key={r.address} className="flex items-center justify-between">
                  <span className="font-medium text-ink">
                    {r.symbol} {!r.enabled ? "(disabled)" : ""}
                  </span>
                  <span className="font-mono text-ink-2">
                    {formatTokenAmount(r.diamondBalanceRaw, r.decimals, 2)}
                  </span>
                </div>
              ))
            ) : (
              <span className="text-ink-3">…</span>
            )}
            {isConnected && snapshot ? (
              <div className="mt-1 border-t border-line pt-2 text-[11px] text-ink-3">
                USDC: <strong className="font-mono text-ink">{formatTokenAmount(snapshot.userUsdcBalance, 6, 4)}</strong>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 text-xs">
            <h2 className="font-semibold uppercase tracking-wide text-ink-3">
              {t("contractsTitle")}
            </h2>
            <AddressLink label="Diamond" address={ADDRESSES.diamond} />
            <AddressLink label="cBRL" address={snapshot?.cbrlAddress ?? ADDRESSES.cbrl} />
            <AddressLink label="BRS" address={ADDRESSES.brs} />
            <AddressLink label="BRLA" address={ADDRESSES.brla} />
            <AddressLink label="USDC" address={ADDRESSES.usdc} />
          </div>
        </section>

        {/* Custom Base RPC selector */}
        <footer className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 text-xs">
          <div className="flex items-center justify-between">
            <label htmlFor="rpc-input" className="font-semibold uppercase tracking-wide text-ink-3">
              {t("rpcLabel")}
            </label>
            {rpcUrl !== DEFAULT_BASE_RPC ? (
              <button
                type="button"
                onClick={() => {
                  setRpcDraft(DEFAULT_BASE_RPC);
                  onRpcChange(DEFAULT_BASE_RPC);
                }}
                className="text-petrol underline"
              >
                {t("rpcReset")}
              </button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <input
              id="rpc-input"
              type="url"
              value={rpcDraft}
              onChange={(e) => setRpcDraft(e.target.value)}
              className="flex-1 rounded-xl border border-line bg-cream px-3 py-2 font-mono text-xs text-ink outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const next = rpcDraft.trim();
                if (next.startsWith("http://") || next.startsWith("https://")) {
                  onRpcChange(next);
                }
              }}
              className="rounded-xl border border-line bg-cream-2 px-3 py-2 font-semibold text-ink hover:bg-line/40"
            >
              OK
            </button>
          </div>
        </footer>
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

function AddressLink({ label, address }: { label: string; address: Address }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-ink-3">{label}</span>
      <a
        href={`${BASESCAN_URL}/address/${address}`}
        target="_blank"
        rel="noreferrer"
        className="font-mono text-petrol hover:underline"
      >
        {address.slice(0, 6)}…{address.slice(-4)} ↗
      </a>
    </div>
  );
}
