import { describe, expect, it, vi } from "vitest";
import { encodeFunctionData, parseEther, zeroHash, type Address } from "viem";
import { ADDRESSES } from "./contracts";
import type { BasePublicClient } from "./quotes";
import {
  discoverShared,
  parseWithdrawal,
  personalCall,
  readPersonal,
  readShared,
  sharedCall,
  type Shared,
} from "./savings";

const account = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const address = "0x3333333333333333333333333333333333333333";
const vault = { address, available: 100n, free: 70n } as const;
const shared: Shared = {
  address,
  balance: 100n,
  share: 35n,
  other,
  threshold: 2n,
  pending: null,
  otherFrozen: false,
};
const request = {
  destination: 1,
  status: 1,
  approvals: 1,
  expiresAt: 120n,
  epoch: 2n,
  requester: other as Address,
  recipient: account as Address,
  amount: 10n,
  ref: zeroHash,
};

function mockClient(values: object) {
  return values as BasePublicClient;
}

describe("Reserva withdrawals", () => {
  it("keeps exact cBRL precision and refuses amounts that would round", () => {
    expect(parseWithdrawal("0,000000000000000001")).toBe(1n);
    expect(parseWithdrawal("10.25")).toBe(parseEther("10.25"));
    expect(parseWithdrawal("0.0000000000000000009")).toBeNull();
    expect(parseWithdrawal("-2")).toBeNull();
  });

  it("does not read a predicted vault", async () => {
    const readContract = vi.fn().mockResolvedValue(false);
    expect(await readPersonal(mockClient({ readContract }), account)).toBeNull();
    expect(readContract).toHaveBeenCalledOnce();
  });

  it("uses available net of pending rewards and protects pending principal", async () => {
    const readContract = vi
      .fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(address)
      .mockResolvedValueOnce([100n, 12n, 30n]);
    expect(await readPersonal(mockClient({ readContract }), account)).toEqual(vault);
    expect(readContract).toHaveBeenLastCalledWith(
      expect.objectContaining({
        functionName: "matchBalances",
        address,
      }),
    );
    expect(personalCall(vault, 70n, true)?.functionName).toBe("withdrawMatured");
    expect(personalCall(vault, 71n, false)).toBeNull();
    expect(personalCall(vault, 100n, true)).toMatchObject({
      address,
      functionName: "withdraw",
      args: [100n],
    });
    expect(personalCall(vault, 101n, true)).toBeNull();
    expect(personalCall(vault, 0n, true)).toBeNull();
  });
});

describe("Vaquinha withdrawals", () => {
  it("scans every block once and keeps current members only", async () => {
    const getLogs = vi
      .fn()
      .mockResolvedValue([{ args: { vault: address } }, { args: { vault: other } }]);
    const multicall = vi.fn().mockResolvedValue([true, false]);
    const latest = 67_625_000n;
    const client = mockClient({ getBlockNumber: async () => latest, getLogs, multicall });
    expect(await discoverShared(client, account)).toEqual([address]);
    let end = latest;
    for (const [page] of getLogs.mock.calls) {
      expect(page.address).toBe(ADDRESSES.diamond);
      expect(page.toBlock).toBe(end);
      expect(page.toBlock - page.fromBlock).toBeLessThan(50_000n);
      end = page.fromBlock - 1n;
    }
    expect(end).toBe(67_424_686n);
    expect(multicall.mock.calls[0][0].contracts).toHaveLength(2);
    expect(multicall.mock.calls[0][0].contracts[0]).toMatchObject({
      address,
      functionName: "isMember",
      args: [account],
    });
  });

  it("rejects unregistered addresses and former members", async () => {
    const multicall = vi.fn().mockResolvedValue([[other], 100n, 0n, 1n, [0n, request]]);
    const client = mockClient({
      getBlock: async () => ({ number: 42n, timestamp: 90n }),
      readContract: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true),
      multicall,
    });
    expect(await readShared(client, account, address)).toBeNull();
    expect(multicall).not.toHaveBeenCalled();
    expect(await readShared(client, account, address)).toBeNull();
  });

  it("blocks a second request until the existing one expires on Base", async () => {
    const client = mockClient({
      getBlock: vi
        .fn()
        .mockResolvedValueOnce({ number: 42n, timestamp: 119n })
        .mockResolvedValueOnce({ number: 43n, timestamp: 120n }),
      readContract: async ({ functionName }: { functionName: string }) =>
        functionName === "isSharedReserva",
      multicall: async () => [[account, other], 100n, 35n, 2n, [5n, request]],
    });
    const active = await readShared(client, account, address);
    expect(active?.pending).toMatchObject({ id: 5n, ...request });
    expect(sharedCall(active!, account, account, 10n)).toBeNull();
    const expired = await readShared(client, account, address);
    expect(expired?.pending).toBeNull();
    expect(sharedCall(expired!, account, other, 100n)?.args).toEqual([other, 100n]);
  });

  it("only pays members and respects frozen stakes", () => {
    expect(sharedCall(shared, account, address, 5n)).toBeNull();
    expect(sharedCall(shared, account, account, 101n)).toBeNull();
    expect(sharedCall(shared, account, other, 0n)).toBeNull();
    const limited = { ...shared, otherFrozen: true };
    expect(sharedCall(limited, account, other, 1n)).toBeNull();
    expect(sharedCall(limited, account, account, 36n)).toBeNull();
    expect(sharedCall(limited, account, account, 35n)?.args).toEqual([account, 35n]);
  });

  it("uses the vault's withdrawal selector even for a sole member", () => {
    const solo = { ...shared, other: undefined, threshold: 1n };
    const call = sharedCall(solo, account, account, 100n)!;
    expect(call.address).toBe(address);
    expect(encodeFunctionData(call).slice(0, 10)).toBe("0xda95ebf7");
  });
});
