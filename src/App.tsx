import { Reserva, Vaquitas, WalletHint, openWalletHelp } from "./components/Savings";
import { ContaMark, Icon, TokenMark } from "./components/Marks";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAccount, useConnect, useDisconnect, useSwitchChain, useWriteContract } from "wagmi";
import { formatUnits, type Address, type Hex } from "viem";
import {
  ADDRESSES,
  BASESCAN_URL,
  BASE_CHAIN_ID,
  BRLA_PROOF_URL,
  BRLA_SOCIAL_URL,
  BRS_PROOF_URL,
  BRS_SOCIAL_URL,
  CONTA_APP_URL,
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
  const [mode, setMode] = useState<"convert" | "personal" | "shared">("convert");
  const Savings = mode === "personal" ? Reserva : Vaquitas;
  const [tab, setTab] = useState<OutputTab>("BRS");
  const [amountInput, setAmountInput] = useState("");
  const [slippageBps, setSlippageBps] = useState<number>(100);
  const [tx, setTx] = useState<TxPhase>({ state: "idle" });

  const t = (key: DictKey, vars?: Record<string, string>) => translate(locale, key, vars);

  const publicClient = useMemo(() => makeBasePublicClient(), []);
  const queryClient = useQueryClient();

  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending: connecting, isError: connectFailed } = useConnect();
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
    enabled: Boolean(mode === "convert" && tab === "USDC" && snapshot && rawContaIn > 0n),
    queryFn: () => quoteCbrlToUsdc(publicClient, snapshot!, rawContaIn),
    staleTime: 10_000,
  });

  const usdcQuote = usdcQuoteQuery.data ?? null;

  const existingReserveForSwap = useMemo(() => {
    if (mode !== "convert" || tab !== "USDC" || !snapshot) return null;
    if (brsReserve && brsReserve.userBalanceRaw > 0n) return brsReserve;
    if (brlaReserve && brlaReserve.userBalanceRaw > 0n) return brlaReserve;
    return null;
  }, [mode, tab, snapshot, brsReserve, brlaReserve]);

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
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["protocol-snapshot"] }),
      queryClient.invalidateQueries({ queryKey: ["savings"] }),
    ]);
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
      await refreshAll();
      setTx({ state: "done", label, hash });
      return true;
    } catch (err) {
      const message =
        (err as { shortMessage?: string; message?: string })?.shortMessage ??
        (err as Error)?.message ??
        String(err);
      setTx({ state: "error", message });
      return false;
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

  const intlLocale = { es: "es-CL", pt: "pt-BR", en: "en-US" }[locale];
  const decimal = (num: number) => num.toLocaleString(intlLocale, { maximumFractionDigits: 2 });
  const amount = (value: bigint, decimals: number, digits = 2) => {
    const formatted = formatTokenAmount(value, decimals, digits);
    const localized =
      locale === "en" ? formatted : formatted.replace(/[.,]/g, (c) => (c === "." ? "," : "."));
    return value > 0n && formatted === "0"
      ? "< " + (1 / 10 ** digits).toLocaleString(intlLocale, { maximumFractionDigits: digits })
      : localized;
  };

  const zero = locale === "en" ? "0.00" : "0,00";
  const estimate =
    rawContaIn === 0n
      ? zero
      : tab === "USDC"
        ? usdcQuote
          ? amount(usdcQuote.netUsdcOut, 6, 4)
          : null
        : redeemBreakdown && selectedReserve
          ? amount(redeemBreakdown.netReserveOut, selectedReserve.decimals, 4)
          : null;
  const backingPct =
    snapshot && snapshot.totalLiabilitiesCbrl > 0n
      ? Number((snapshot.totalBackingCbrl * 10_000n) / snapshot.totalLiabilitiesCbrl) / 100
      : null;
  const brsShare =
    snapshot && brsReserve && snapshot.totalBackingCbrl > 0n
      ? Number(brsReserve.diamondBalanceCbrl) / Number(snapshot.totalBackingCbrl)
      : null;
  const reserveRows = [
    {
      symbol: "BRS",
      reserve: brsReserve,
      href: BRS_PROOF_URL,
      source: "Fact Finance · Nora",
    },
    {
      symbol: "BRLA",
      reserve: brlaReserve,
      href: BRLA_PROOF_URL,
      source: "Avenia · BRLA",
    },
  ];

  useEffect(() => {
    if (window.location.hash === "#wallet-help") openWalletHelp();
  }, []);

  function selectMode(option: typeof mode) {
    setMode(option);
    setTx({ state: "idle" });
  }

  return (
    <div className="shell" lang={locale}>
      <header className="masthead">
        <div className="brand" aria-label="Conta Exit">
          <ContaMark />
          conta <em>Exit</em>
        </div>
        <nav aria-label={t("language")}>
          {(["es", "pt", "en"] as const).map((loc) => (
            <button
              key={loc}
              type="button"
              lang={loc}
              aria-pressed={locale === loc}
              onClick={() => {
                setLocale(loc);
                document.documentElement.lang = loc;
              }}
            >
              {loc.toUpperCase()}
            </button>
          ))}
        </nav>
        <a
          className="github"
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub"
        >
          <GitHubIcon />
          <span>GitHub</span>
          <Icon name="external" />
        </a>
      </header>

      <main>
        <div className="intro">
          <img
            className="illustration"
            src={new URL("./components/Bay.svg", import.meta.url).href}
            alt=""
            width="520"
            height="206"
          />
          <h1>
            {t("title")} <em>cBRL</em>
          </h1>
          <p>{linkReserveSymbols(t("aboutBody"))}</p>
          <p>{t("independence")}</p>
          <details>
            <summary>
              <Icon name="key" />
              {t("keyHelp")}
              <Icon name="chevron" />
            </summary>
            <p>{t("keyInstructions")}</p>
          </details>
        </div>

        <section className="converter" aria-labelledby="converter-title">
          <div className="panel">
            <div className="row">
              <h2 id="converter-title">{t(mode === "convert" ? "converter" : "withdraw")}</h2>
              {isConnected && address ? (
                <button
                  className="account"
                  disabled={busy}
                  onClick={() => disconnect()}
                  title={t("disconnect")}
                >
                  {address.slice(0, 6)}…{address.slice(-4)} · {t("disconnect")}
                </button>
              ) : (
                <span className="network">Base</span>
              )}
            </div>
            <div className="modes" role="group" aria-labelledby="converter-title">
              {(["convert", "personal", "shared"] as const).map((option) => (
                <button
                  key={option}
                  id={`mode-${option}`}
                  disabled={busy}
                  aria-pressed={mode === option}
                  onClick={() => selectMode(option)}
                >
                  {t(option)}
                </button>
              ))}
            </div>
            <div className="status" role="status">
              {wrongNetwork && <p>{t("wrongNetwork")}</p>}
              {isConnected && snapshot?.userEthBalance === 0n && <p>{t("noEthGas")}</p>}
              {isConnected && snapshot?.userFrozen && <p>{t("frozenBanner")}</p>}
              {mode === "convert" && snapshot?.stablecoinPaused && <p>{t("pausedBanner")}</p>}
              {mode === "convert" && snapshot?.redeemLiveOnChain === false && (
                <p>{t("upgradePendingBanner")}</p>
              )}
            </div>

            {mode !== "convert" ? (
              <div className="savings">
                <p>{t(mode === "personal" ? "withdrawIntro" : "sharedIntro")}</p>
                {!isConnected && <WalletHint t={t} shared={mode === "shared"} />}
                {address && isConnected && !wrongNetwork && (
                  <Savings
                    key={address}
                    account={address}
                    client={publicClient}
                    busy={busy}
                    frozen={!!snapshot?.userFrozen}
                    locale={locale}
                    amount={amount}
                    t={t}
                    runTx={runTx}
                  />
                )}
              </div>
            ) : (
              <>
                <div className="row input-label">
                  <label htmlFor="cbrl-amount">{t("amountLabel")}</label>
                  {isConnected && (
                    <span className="balance">
                      {t("balanceLabel")} {snapshot ? amount(snapshot.userCbrlBalance, 18) : "—"}{" "}
                      cBRL
                      {snapshot && snapshot.userCbrlBalance > 0n && (
                        <button
                          disabled={busy}
                          onClick={() => setAmountInput(formatUnits(snapshot.userCbrlBalance, 18))}
                        >
                          {t("max")}
                        </button>
                      )}
                    </span>
                  )}
                </div>
                <div className="amount-field">
                  <input
                    id="cbrl-amount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={zero}
                    disabled={busy}
                    value={amountInput}
                    aria-invalid={parsedInput === null}
                    onChange={(e) => setAmountInput(e.target.value)}
                  />
                  <span>
                    <TokenMark symbol="cBRL" />
                    cBRL
                  </span>
                </div>

                <fieldset className="choices" disabled={busy}>
                  <legend>{t("outputLabel")}</legend>
                  <div>
                    {(["BRS", "BRLA", "USDC"] as const).map((symbol) => (
                      <button
                        key={symbol}
                        type="button"
                        aria-pressed={symbol === tab}
                        onClick={() => {
                          setTab(symbol);
                          setTx({ state: "idle" });
                        }}
                      >
                        <TokenMark symbol={symbol} />
                        {symbol}
                      </button>
                    ))}
                  </div>
                </fieldset>

                {tab === "BRLA" && (
                  <div className="liquidity-note warning" role="note">
                    <p>{t("brlaLowLiquidityWarning")}</p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setTab("BRS");
                        setTx({ state: "idle" });
                      }}
                    >
                      {t("switchToBrs")}
                    </button>
                  </div>
                )}

                <div className="quote">
                  <div className="row">
                    <span>{t("protocolFee")}</span>
                    <strong>{decimal((snapshot?.selfServeFeeBps ?? 250) / 100)}%</strong>
                  </div>
                  {tab === "USDC" && (
                    <>
                      {usdcQuote && (
                        <div className="row route">
                          <span>{t("routeLabel")}</span>
                          <strong>{usdcQuote.venueLabel}</strong>
                        </div>
                      )}
                      <div className="row">
                        <span>{t("slippageLabel")}</span>
                        <div className="slippage" role="group" aria-label={t("slippageLabel")}>
                          {SLIPPAGE_OPTIONS.map((bps) => (
                            <button
                              key={bps}
                              type="button"
                              disabled={busy}
                              aria-pressed={bps === slippageBps}
                              onClick={() => setSlippageBps(bps)}
                            >
                              {decimal(bps / 100)}%
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                  <div className="row estimate" aria-live="polite">
                    <span>{t("estimatedOut")}</span>
                    <strong>
                      {tab === "USDC" && usdcQuoteQuery.isFetching && !usdcQuote
                        ? t("loadingQuote")
                        : `${estimate ?? "—"} ${tab}`}
                    </strong>
                  </div>
                </div>

                <div className="status error" role="alert">
                  {parsedInput === null && <p>{t("invalidAmount")}</p>}
                  {insufficientBalance && <p>{t("insufficientBalance")}</p>}
                  {insufficientReserveLiquidity && <p>{t("insufficientLiquidity")}</p>}
                  {tab === "USDC" &&
                    rawContaIn > 0n &&
                    snapshot &&
                    !usdcQuoteQuery.isFetching &&
                    !usdcQuote && <p>{t("noQuote")}</p>}
                </div>
              </>
            )}
            {!isConnected && connectFailed && (
              <div className="status error" role="alert">
                {t("connectError")}
              </div>
            )}
            {!isConnected ? (
              <button
                className="primary"
                disabled={connecting || connectors.length === 0}
                onClick={() => connect({ connector: connectors[0] })}
              >
                <Icon name="wallet" />
                {connecting ? t("connecting") : t("connectWallet")}
              </button>
            ) : wrongNetwork ? (
              <button
                className="primary"
                disabled={switching}
                onClick={() => switchChain({ chainId: BASE_CHAIN_ID })}
              >
                {t("switchToBase")}
              </button>
            ) : mode !== "convert" ? null : tab === "USDC" ? (
              <button
                className="primary"
                disabled={!canExecutePrimary}
                onClick={() =>
                  usdcQuote && void handleDirectRedeem(usdcQuote.reserve, usdcQuote.contaIn)
                }
              >
                {t("step1RedeemAction", { symbol: usdcQuote?.reserve.symbol ?? "BRS / BRLA" })}
              </button>
            ) : (
              <button
                className="primary"
                disabled={!canExecutePrimary}
                onClick={() =>
                  selectedReserve &&
                  redeemBreakdown &&
                  void handleDirectRedeem(selectedReserve, redeemBreakdown.contaIn)
                }
              >
                {t("redeemAction", { symbol: tab })}
              </button>
            )}

            {isConnected && tab === "USDC" && existingReserveForSwap && (
              <section className="swap">
                <h3>{t("existingReserveSwapTitle", { symbol: existingReserveForSwap.symbol })}</h3>
                <p>
                  {amount(
                    existingReserveForSwap.userBalanceRaw,
                    existingReserveForSwap.decimals,
                    existingReserveForSwap.decimals,
                  )}{" "}
                  {existingReserveForSwap.symbol}
                </p>
                {existingSwapQuote ? (
                  <>
                    <strong>≈ {amount(existingSwapQuote.amountOut, 6, 4)} USDC</strong>
                    <p>{existingSwapQuote.venueLabel}</p>
                  </>
                ) : (
                  <p>{existingSwapQuoteQuery.isFetching ? t("loadingQuote") : t("noQuote")}</p>
                )}
                <button
                  className="primary"
                  disabled={busy || wrongNetwork || !existingSwapQuote}
                  onClick={() => void handleSwapExistingReserveToUsdc(existingReserveForSwap)}
                >
                  {step2ButtonLabel}
                </button>
              </section>
            )}
            {tx.state !== "idle" && (
              <div className={`transaction ${tx.state}`} role="status">
                {tx.state === "error" ? (
                  tx.message
                ) : tx.state === "signing" ? (
                  t("txPending")
                ) : (
                  <>
                    {tx.state === "done" ? t("txSuccess") : t("txConfirming")}{" "}
                    <a href={`${BASESCAN_URL}/tx/${tx.hash}`} target="_blank" rel="noreferrer">
                      {t("viewOnBasescan")} <Icon name="external" />
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
          <a className="pix" href={CONTA_APP_URL} target="_blank" rel="noreferrer">
            <Icon name="pix" />
            <span>
              <strong>{t("pix")}</strong>
              <small>10 cBRL → 10 BRL</small>
            </span>
            <span>
              {t("pixApp")} <Icon name="external" />
            </span>
          </a>
        </section>
      </main>

      <section className="reserves" aria-labelledby="reserves-title">
        <div className="row">
          <h2 id="reserves-title">{t("liquidityTitle")}</h2>
          {snapshotQuery.isError || snapshotQuery.isPaused ? (
            <button className="retry" onClick={() => void snapshotQuery.refetch()}>
              {t("retry")}
            </button>
          ) : snapshot ? (
            <span className="live">{t("live")}</span>
          ) : (
            <span>{t("loading")}</span>
          )}
          <a href={`${BASESCAN_URL}/address/${ADDRESSES.diamond}`} target="_blank" rel="noreferrer">
            {t("viewOnBasescan")} <Icon name="external" />
          </a>
        </div>
        <div className="figures">
          <dl>
            <div>
              <dt>{t("supplyLabel")}</dt>
              <dd>{snapshot ? amount(snapshot.totalLiabilitiesCbrl, 18) : "—"}</dd>
            </div>
            <div>
              <dt>{t("backingLabel")}</dt>
              <dd>{snapshot ? amount(snapshot.totalBackingCbrl, 18) : "—"}</dd>
            </div>
            <div>
              <dt>{t("coverage")}</dt>
              <dd>{backingPct !== null ? decimal(backingPct) + "%" : "—"}</dd>
            </div>
          </dl>
          <div className="breakdown">
            <div className="split" aria-hidden="true">
              {brsShare !== null && (
                <>
                  <span style={{ flex: brsShare }} />
                  <span style={{ flex: 1 - brsShare }} />
                </>
              )}
            </div>
            <div className="row">
              {reserveRows.map(({ symbol, reserve }) => (
                <div key={symbol}>
                  <span>{symbol}</span>{" "}
                  <strong>
                    {reserve ? amount(reserve.diamondBalanceRaw, reserve.decimals) : "—"}
                  </strong>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="proofs">
          <span>{t("proofs")}</span>
          {reserveRows.map(({ symbol, href, source }) => (
            <a key={symbol} href={href} target="_blank" rel="noreferrer">
              {symbol} · {source} <Icon name="external" />
            </a>
          ))}
        </div>
      </section>

      <section className="faq" aria-labelledby="faq-title">
        <h2 id="faq-title">{t("faqTitle")}</h2>
        <div className="faq-list">
          {(
            [
              ["faqSavingsQ", "faqSavingsA"],
              ["faqWalletQ", "faqWalletA"],
              ["faqPersonalQ", "faqPersonalA"],
              ["faqSharedQ", "faqSharedA"],
              ["faqBrsVsBrlaQ", "faqBrsVsBrlaA"],
              ["faqFeeQ", "faqFeeA"],
              ["faqVerifyQ", "faqVerifyA"],
              ["faqOfflineQ", "faqOfflineA"],
            ] as const
          ).map(([qKey, aKey], index) => (
            <details
              key={qKey}
              id={qKey === "faqWalletQ" ? "wallet-help" : undefined}
              open={index === 0}
            >
              <summary>
                <span>{t(qKey)}</span>
                <Icon name="chevron" />
              </summary>
              {qKey === "faqWalletQ" ? (
                <>
                  <ol>
                    <li>{t(aKey)}</li>
                    <li>{t("faqWalletImport")}</li>
                    <li>{t("faqWalletConnect")}</li>
                  </ol>
                  <p>
                    <strong>{t("faqWalletSafety")}</strong>
                  </p>
                </>
              ) : (
                <p>{t(aKey)}</p>
              )}
              {qKey === "faqSavingsQ" && (
                <div className="faq-shortcuts">
                  {(["personal", "shared"] as const).map((option) => (
                    <button
                      key={option}
                      disabled={busy}
                      onClick={() => {
                        selectMode(option);
                        const tab = document.getElementById(`mode-${option}`);
                        tab?.focus({ preventScroll: true });
                        tab?.scrollIntoView({ block: "center" });
                      }}
                    >
                      {t(option === "personal" ? "openPersonal" : "openShared")}
                    </button>
                  ))}
                </div>
              )}
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function linkReserveSymbols(text: string) {
  return text.split(/\b(BRS|BRLA)\b/).map((part, index) => {
    if (part === "BRS" || part === "BRLA") {
      return (
        <a
          key={`${part}-${index}`}
          href={part === "BRS" ? BRS_SOCIAL_URL : BRLA_SOCIAL_URL}
          target="_blank"
          rel="noreferrer"
        >
          {part}
        </a>
      );
    }
    return part;
  });
}

function GitHubIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.05 11.05 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.13 0 1.54-.01 2.78-.01 3.16 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}
