import { describe, expect, it } from "vitest";
import { PUBLIC_BASE_RPCS } from "./contracts";
import { resolveBaseRpcUrls } from "./wagmi";

describe("resolveBaseRpcUrls", () => {
  it("puts a valid custom RPC URL first and keeps public RPC fallbacks", () => {
    const urls = resolveBaseRpcUrls("  https://base-mainnet.g.alchemy.com/v2/demo-key  ");
    expect(urls[0]).toBe("https://base-mainnet.g.alchemy.com/v2/demo-key");
    expect(urls.slice(1)).toEqual([...PUBLIC_BASE_RPCS]);
  });

  it("ignores blank or invalid URLs and falls back to public RPCs", () => {
    expect(resolveBaseRpcUrls("")).toEqual([...PUBLIC_BASE_RPCS]);
    expect(resolveBaseRpcUrls("not-a-url")).toEqual([...PUBLIC_BASE_RPCS]);
    expect(resolveBaseRpcUrls("ftp://example.com")).toEqual([...PUBLIC_BASE_RPCS]);
  });

  it("deduplicates if the custom URL matches a public fallback", () => {
    const urls = resolveBaseRpcUrls(PUBLIC_BASE_RPCS[0]);
    expect(urls).toEqual([...PUBLIC_BASE_RPCS]);
  });
});
