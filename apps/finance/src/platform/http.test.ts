import { MARKET_USER_AGENT } from "@study/finance-module";
import { describe, expect, it } from "vitest";
import { type PluginFetch, pluginHttp } from "./http";

describe("pluginHttp", () => {
  it("sends GET with our User-Agent and returns status and body", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetch: PluginFetch = async (url, init) => {
      seen.push({ url, headers: init.headers });
      return { status: 200, text: async () => "[]" };
    };
    const http = pluginHttp(async () => fetch);
    expect(await http("https://bank.gov.ua/x")).toEqual({ status: 200, body: "[]" });
    expect(seen[0]?.headers["User-Agent"]).toBe(MARKET_USER_AGENT);
  });

  it("propagates network errors (the market layer turns them into stale cache)", async () => {
    const http = pluginHttp(async () => async () => {
      throw new Error("url not allowed on the configured scope");
    });
    await expect(http("https://example.com")).rejects.toThrow(/scope/);
  });
});
