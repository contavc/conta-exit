import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useWriteContract } from "wagmi";
import { formatUnits, isAddress, type Address, type Hex } from "viem";
import { BASE_CHAIN_ID, BASESCAN_URL, PUBLIC_BASE_RPCS, sameAddress } from "../lib/contracts";
import type { DictKey, Locale } from "../lib/i18n";
import type { BasePublicClient } from "../lib/quotes";
import {
  discoverShared,
  parseWithdrawal,
  personalCall,
  readPersonal,
  readShared,
  sharedCall,
  PERSONAL_ABI,
  SHARED_ABI,
  type Personal,
  type Shared,
} from "../lib/savings";
import { configuredBaseRpcUrl, makeBasePublicClient } from "../lib/wagmi";
import { Icon, TokenMark } from "./Marks";

interface Props {
  account: Address;
  client: BasePublicClient;
  busy: boolean;
  frozen: boolean;
  locale: Locale;
  t: (key: DictKey, vars?: Record<string, string>) => string;
  amount: (value: bigint, decimals: number, digits?: number) => string;
  runTx: (label: string, send: () => Promise<Hex>) => Promise<boolean>;
}

function Retry({ t, retry }: { t: Props["t"]; retry: () => void }) {
  return (
    <button className="retry" onClick={retry}>
      {t("retry")}
    </button>
  );
}

export function Reserva(props: Props) {
  const { account, client, t } = props;
  const query = useQuery({
    queryKey: ["savings", account, "personal"],
    queryFn: () => readPersonal(client, account),
    refetchInterval: 20_000,
  });
  if (query.isError || query.isPaused) return <Retry t={t} retry={query.refetch} />;
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  if (!query.data) return <p>{t("noSavings")}</p>;
  return <Withdrawal {...props} vault={query.data} />;
}

function short(address: Address) {
  return address.slice(0, 8) + "…" + address.slice(-6);
}

export function Vaquitas(props: Props) {
  const { account, busy, t } = props;
  const [selected, setSelected] = useState<string>();
  const [manual, setManual] = useState("");
  const list = useQuery({
    queryKey: ["vaquitas", account],
    // PublicNode accepts address-filtered 50k-block pages. Keep custom RPCs first.
    queryFn: ({ signal }) =>
      discoverShared(
        makeBasePublicClient(configuredBaseRpcUrl() ?? PUBLIC_BASE_RPCS[1]),
        account,
        signal,
      ),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const addresses = list.data ?? [];
  const address = selected ?? (addresses.length === 1 ? addresses[0] : "");
  return (
    <>
      {list.isError || list.isPaused ? (
        <Retry t={t} retry={list.refetch} />
      ) : list.isPending ? (
        <p role="status">{t("searching")}</p>
      ) : !addresses.length ? (
        <p>{t("notFound")}</p>
      ) : null}
      {addresses.length > 0 && (
        <label>
          {t("chooseVault")}
          <select
            disabled={busy}
            value={address}
            onChange={(e) => {
              setSelected(e.target.value);
              setManual("");
            }}
          >
            <option value="">{t("chooseVault")}</option>
            {addresses.map((a) => (
              <option key={a} value={a}>
                {short(a)}
              </option>
            ))}
            {selected && isAddress(selected) && !addresses.includes(selected) && (
              <option value={selected}>{short(selected)}</option>
            )}
          </select>
        </label>
      )}
      <details>
        <summary>
          {t("lookup")} <Icon name="chevron" />
        </summary>
        <label>
          {t("vaultAddress")}
          <input
            type="text"
            autoComplete="off"
            placeholder="0x…"
            disabled={busy}
            value={manual}
            onChange={(e) => {
              setManual(e.target.value.trim());
              setSelected(e.target.value.trim());
            }}
          />
        </label>
      </details>
      {address &&
        (isAddress(address) ? (
          <SharedVault key={address} {...props} address={address} />
        ) : (
          <p role="alert">{t("invalidVault")}</p>
        ))}
    </>
  );
}

function SharedVault(props: Props & { address: Address }) {
  const { address, account, client, t, amount } = props;
  const query = useQuery({
    queryKey: ["savings", account, address],
    queryFn: () => readShared(client, account, address),
    refetchInterval: 15_000,
  });
  if (query.isError || query.isPaused) return <Retry t={t} retry={query.refetch} />;
  if (query.isPending) return <p role="status">{t("loading")}</p>;
  const vault = query.data;
  if (!vault) return <p role="alert">{t("invalidVault")}</p>;
  return (
    <>
      <a
        className="vault-link"
        href={BASESCAN_URL + "/address/" + address}
        target="_blank"
        rel="noreferrer"
      >
        {address} <Icon name="external" />
      </a>
      <div className="row">
        {t("jointBalance")} <strong>{amount(vault.balance, 18, 6)} cBRL</strong>
      </div>
      <div className="row">
        {t("myShare")} <strong>{amount(vault.share, 18, 6)} cBRL</strong>
      </div>
      {vault.otherFrozen && <p>{t("limited")}</p>}
      {vault.pending ? (
        <Pending {...props} vault={vault} pending={vault.pending} />
      ) : (
        <Withdrawal key={vault.otherFrozen ? "limited" : vault.other} {...props} vault={vault} />
      )}
    </>
  );
}

function Pending({
  vault,
  pending,
  account,
  client,
  t,
  locale,
  amount,
  busy,
  frozen,
  runTx,
}: Props & {
  vault: Shared;
  pending: NonNullable<Shared["pending"]>;
}) {
  const { writeContractAsync } = useWriteContract();
  const mine = sameAddress(account, pending.requester);
  const toMe = sameAddress(account, pending.recipient);
  const canPay =
    pending.amount <= vault.balance &&
    (!vault.otherFrozen || (toMe && pending.amount <= vault.share));
  const cancel = t(mine ? "cancel" : "decline");
  function submit(action: "approveWithdrawal" | "cancelWithdrawal") {
    const call = {
      address: vault.address,
      abi: SHARED_ABI,
      functionName: action,
      args: [pending.id],
      account,
    } as const;
    void runTx(action === "approveWithdrawal" ? t("approve") : cancel, async () => {
      await client.simulateContract(call);
      return writeContractAsync({ ...call, chainId: BASE_CHAIN_ID });
    });
  }
  return (
    <div className="pending-request">
      <h3>{t("pendingRequest")}</h3>
      <strong>{amount(pending.amount, 18, 18)} cBRL</strong>
      <p>
        {t("requestedBy")} · {mine ? t("toMe") : short(pending.requester)}
      </p>
      <p>
        {t("to")} · {t(toMe ? "toMe" : "otherMember")}
      </p>
      <strong className="vault-link">{pending.recipient}</strong>
      <p>
        {t("expires")} · {new Date(Number(pending.expiresAt) * 1000).toLocaleString(locale)}
      </p>
      {!mine && (
        <button
          className="primary"
          disabled={busy || frozen || !canPay}
          onClick={() => submit("approveWithdrawal")}
        >
          {t("approve")}
        </button>
      )}
      <button disabled={busy} onClick={() => submit("cancelWithdrawal")}>
        {cancel}
      </button>
    </div>
  );
}

function Withdrawal({
  vault,
  client,
  account,
  locale,
  amount,
  t,
  busy,
  frozen,
  runTx,
}: Props & {
  vault: Shared | Personal;
}) {
  const { writeContractAsync } = useWriteContract();
  const [raw, setRaw] = useState("");
  const [recipient, setRecipient] = useState(account);
  const [accepted, setAccepted] = useState<string>();
  const shared = "threshold" in vault ? vault : null;
  const personal = "free" in vault ? vault : null;

  const available =
    "free" in vault ? vault.available : vault.otherFrozen ? vault.share : vault.balance;
  const parsed = parseWithdrawal(raw);
  const value = parsed ?? 0n;
  const needsPreview = !!personal && value > personal.free && value <= available;
  const previewCall = {
    address: vault.address,
    abi: PERSONAL_ABI,
    functionName: "previewWithdraw",
    args: [value],
  } as const;
  const preview = useQuery({
    queryKey: ["savings", account, vault.address, "preview", value.toString()],
    queryFn: () => client.readContract(previewCall),
    enabled: needsPreview,
  });
  const loss = preview.data;
  const consent = `${value}/${loss}`;
  const call =
    "free" in vault
      ? personalCall(vault, value, loss !== undefined && accepted === consent && preview.isSuccess)
      : sharedCall(vault, account, recipient, value);
  const action = t(shared && shared.threshold > 1n ? "request" : "withdraw");

  async function submit() {
    if (!call || busy || frozen) return;
    const ok = await runTx(action, async () => {
      if (call.functionName === "withdraw" && (await client.readContract(previewCall)) !== loss) {
        setAccepted(undefined);
        void preview.refetch();
        throw new Error(t("matchChanged"));
      }
      if (call.functionName === "requestWithdrawal") {
        await client.simulateContract({ ...call, account });
        return writeContractAsync({ ...call, account, chainId: BASE_CHAIN_ID });
      }
      await client.simulateContract({ ...call, account });
      return writeContractAsync({ ...call, account, chainId: BASE_CHAIN_ID });
    });
    if (ok) {
      setRaw("");
      setAccepted(undefined);
      setRecipient(account);
    }
  }

  return (
    <div>
      {shared?.other && !shared.otherFrozen && (
        <label>
          {t("to")}
          <select
            disabled={busy}
            value={recipient}
            onChange={(e) => {
              if (isAddress(e.target.value)) setRecipient(e.target.value);
            }}
          >
            <option value={account}>
              {t("toMe")} · {short(account)}
            </option>
            <option value={shared.other}>
              {t("otherMember")} · {short(shared.other)}
            </option>
          </select>
          {recipient !== account && <span className="vault-link">{recipient}</span>}
        </label>
      )}
      <div className="row input-label">
        <label htmlFor="withdraw-amount">{t("withdrawAmount")}</label>
        <span className="balance">
          {t("balanceLabel")} {amount(available, 18, 6)} cBRL
          {available > 0n && (
            <button disabled={busy} onClick={() => setRaw(formatUnits(available, 18))}>
              {t("max")}
            </button>
          )}
        </span>
      </div>
      <div className="amount-field">
        <input
          id="withdraw-amount"
          inputMode="decimal"
          autoComplete="off"
          placeholder={locale === "en" ? "0.00" : "0,00"}
          value={raw}
          disabled={busy}
          aria-invalid={parsed === null || value > available}
          onChange={(e) => {
            setRaw(e.target.value);
            setAccepted(undefined);
          }}
        />
        <span>
          <TokenMark symbol="cBRL" /> cBRL
        </span>
      </div>
      {personal && personal.free < available && (
        <div className="row balance">
          {t("freeAmount")}
          <button disabled={busy} onClick={() => setRaw(formatUnits(personal.free, 18))}>
            {amount(personal.free, 18, 6)} cBRL
          </button>
        </div>
      )}
      {needsPreview &&
        (preview.isError || preview.isPaused ? (
          <Retry t={t} retry={preview.refetch} />
        ) : loss === undefined ? (
          <p>{t("loading")}</p>
        ) : (
          <label className="liquidity-note warning">
            <input
              type="checkbox"
              checked={accepted === consent}
              disabled={busy}
              onChange={(e) => setAccepted(e.target.checked ? consent : undefined)}
            />
            {t("matchLoss", { amount: amount(loss, 18, 18) })}
          </label>
        ))}
      {shared && shared.threshold > 1n && <p>{t("approvalWindow")}</p>}
      <div className="status error" role="alert">
        {parsed === null && <p>{t("invalidAmount")}</p>}
        {value > available && <p>{t("insufficientBalance")}</p>}
      </div>
      <button className="primary" disabled={busy || frozen || !call} onClick={submit}>
        {action}
      </button>
    </div>
  );
}
