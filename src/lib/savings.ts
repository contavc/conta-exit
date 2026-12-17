import { parseAbi, parseAbiItem, zeroAddress, type Address } from "viem";
import { ADDRESSES, CBRL_ABI, sameAddress } from "./contracts";
import type { BasePublicClient } from "./quotes";
import { parseAmountInput } from "./math";

const registry = {
  address: ADDRESSES.diamond,
  abi: parseAbi([
    "function reservaAddresses(address account, uint256 offset) view returns (address personal, address[] shared, uint256 nextOffset)",
    "function isSavingsVaultDeployed(address owner) view returns (bool)",
    "function savingsVaultOf(address owner) view returns (address)",
    "function isSharedReserva(address vault) view returns (bool)",
  ]),
};

export const PERSONAL_ABI = parseAbi([
  "function matchBalances() view returns (uint256 available, uint256 pending, uint256 principal)",
  "function previewWithdraw(uint256 amount) view returns (uint256 cancelled)",
  "function withdrawMatured(uint256 amount)",
  "function withdraw(uint256 amount)",
]);

export const SHARED_ABI = parseAbi([
  "function isMember(address account) view returns (bool)",
  "function members() view returns (address[])",
  "function balance() view returns (uint256)",
  "function shareOf(address member) view returns (uint256)",
  "function threshold() view returns (uint256)",
  "function openRequest() view returns (uint256 id, (uint8 destination, uint8 status, uint32 approvals, uint64 expiresAt, uint64 epoch, address requester, address recipient, uint256 amount, bytes32 ref) r)",
  "function requestWithdrawal(address recipient, uint256 amount) returns (uint256)",
  "function approveWithdrawal(uint256 id)",
  "function cancelWithdrawal(uint256 id)",
]);

export function parseWithdrawal(raw: string) {
  // parseUnits rounds excess precision. Never change a withdrawal amount.
  return /[.,]\d{19}/.test(raw) ? null : parseAmountInput(raw);
}

function directoryPage(
  client: BasePublicClient,
  account: Address,
  offset: bigint,
  blockNumber?: bigint,
) {
  return client.readContract({
    ...registry,
    functionName: "reservaAddresses",
    args: [account, offset],
    blockNumber,
  });
}

async function personalAddress(client: BasePublicClient, account: Address) {
  // Older diamonds and those still backfilling the directory use the original views.
  const page = await directoryPage(client, account, 0n).catch(() => null);
  if (page) return page[0] === zeroAddress ? null : page[0];

  const args = [account] as const;
  // savingsVaultOf also returns predicted addresses for undeployed vaults.
  if (!(await client.readContract({ ...registry, functionName: "isSavingsVaultDeployed", args }))) {
    return null;
  }
  return client.readContract({ ...registry, functionName: "savingsVaultOf", args });
}

export async function readPersonal(client: BasePublicClient, account: Address) {
  const address = await personalAddress(client, account);
  if (!address) return null;
  const [available, , principal] = await client.readContract({
    address,
    abi: PERSONAL_ABI,
    functionName: "matchBalances",
  });
  return { address, available, free: available - principal };
}

// SharedReservaFacet installation on Base. Only the diamond emits the registry
// event. Creators and invitees can both leave, so check current membership.
const FIRST_BLOCK = 67_424_687n;
const RANGE = 50_000n;
const created = parseAbiItem(
  "event SharedReservaCreated(address indexed vault, address indexed creator, bytes32 salt)",
);

export async function discoverShared(
  client: BasePublicClient,
  account: Address,
  signal?: AbortSignal,
) {
  const latest = await client.getBlockNumber();
  const first = await directoryPage(client, account, 0n, latest).catch(() => null);
  signal?.throwIfAborted();
  if (first) {
    const addresses = [...first[1]];
    let offset = first[2];
    // A page of former memberships can be empty and still have a successor.
    while (offset !== 0n) {
      const [, page, next] = await directoryPage(client, account, offset, latest);
      signal?.throwIfAborted();
      if (next !== 0n && next <= offset) throw new Error("Invalid Reserva directory cursor");
      addresses.push(...page);
      offset = next;
    }
    return addresses;
  }

  // Until publication, discover existing vaults from the original registry events.
  const vaults = new Set<Address>();
  // Public RPCs cap eth_getLogs ranges and require a contract address.
  for (let end = latest; end >= FIRST_BLOCK; end -= 4n * RANGE) {
    signal?.throwIfAborted();
    const pages = [];
    for (let i = 0n; i < 4n && end - i * RANGE >= FIRST_BLOCK; i++) {
      const toBlock = end - i * RANGE;
      const start = toBlock - RANGE + 1n;
      pages.push(
        client.getLogs({
          address: registry.address,
          event: created,
          strict: true,
          fromBlock: start < FIRST_BLOCK ? FIRST_BLOCK : start,
          toBlock,
        }),
      );
    }
    for (const page of await Promise.all(pages)) {
      for (const log of page) vaults.add(log.args.vault);
    }
  }
  if (!vaults.size) return [];
  signal?.throwIfAborted();
  const addresses = [...vaults];
  const joined = await client.multicall({
    allowFailure: false,
    contracts: addresses.map(
      (address) =>
        ({
          address,
          abi: SHARED_ABI,
          functionName: "isMember",
          args: [account],
        }) as const,
    ),
  });
  return addresses.filter((_, index) => joined[index]);
}

export async function readShared(client: BasePublicClient, account: Address, address: Address) {
  const block = await client.getBlock();
  const blockNumber = block.number;
  const registered = await client.readContract({
    ...registry,
    functionName: "isSharedReserva",
    args: [address],
    blockNumber,
  });
  if (!registered) return null;

  const vault = { address, abi: SHARED_ABI };
  const [members, balance, share, threshold, [id, request]] = await client.multicall({
    blockNumber,
    allowFailure: false,
    contracts: [
      { ...vault, functionName: "members" },
      { ...vault, functionName: "balance" },
      { ...vault, functionName: "shareOf", args: [account] },
      { ...vault, functionName: "threshold" },
      { ...vault, functionName: "openRequest" },
    ],
  });
  if (!members.some((member) => sameAddress(member, account))) return null;
  const other = members.find((member) => !sameAddress(member, account));
  const otherFrozen =
    other &&
    (await client.readContract({
      address: ADDRESSES.cbrl,
      abi: CBRL_ABI,
      functionName: "frozen",
      args: [other],
      blockNumber,
    }));
  return {
    address,
    balance,
    share,
    other,
    otherFrozen,
    threshold,
    // Expired requests remain in storage until a new one replaces them.
    pending: id !== 0n && request.expiresAt > block.timestamp ? { ...request, id } : null,
  };
}

export type Personal = NonNullable<Awaited<ReturnType<typeof readPersonal>>>;
export type Shared = NonNullable<Awaited<ReturnType<typeof readShared>>>;

export function personalCall(vault: Personal, amount: bigint, acceptLoss: boolean) {
  if (amount <= 0n || amount > vault.available || (amount > vault.free && !acceptLoss)) return null;
  return {
    address: vault.address,
    abi: PERSONAL_ABI,
    // Protect free withdrawals against changes between preview and mining.
    functionName: amount > vault.free ? "withdraw" : "withdrawMatured",
    args: [amount],
  } as const;
}

export function sharedCall(vault: Shared, account: Address, recipient: Address, amount: bigint) {
  if (vault.pending || amount <= 0n || amount > vault.balance) return null;
  if (sameAddress(recipient, account)) {
    if (vault.otherFrozen && amount > vault.share) return null;
  } else if (!vault.other || !sameAddress(recipient, vault.other) || vault.otherFrozen) {
    return null;
  }
  return {
    address: vault.address,
    abi: SHARED_ABI,
    functionName: "requestWithdrawal",
    args: [recipient, amount],
  } as const;
}
