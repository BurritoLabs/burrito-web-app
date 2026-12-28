import { describe, expect, it } from "vitest"
import { fromBech32 } from "@cosmjs/encoding"
import { walletCw20Directory } from "../src/app/wallet/walletCw20Directory"
import { sanitizeAssetIconUrl } from "../src/app/utils/assetIcons"

const existing = "terra1jkndu9w5attpz09ut02sgey5dd3e8sq5watzm0"
const registry = { [existing]: { token: existing, symbol: "EXISTING" } }

describe("wallet-only CW20 discovery", () => {
  it.each([["lunc", 5], ["luna", 8]] as const)("keeps %s candidates chain scoped and unendorsed", (key, count) => {
    const directory = walletCw20Directory(key, registry, {})
    const peer = walletCw20Directory(key === "luna" ? "lunc" : "luna", registry, {})
    const extra = Object.values(directory).filter(t => t.token !== existing)
    expect(extra).toHaveLength(count)
    expect(new Set(extra.map(t => t.symbol.toUpperCase())).size).toBe(count)
    for (const token of extra) {
      expect(fromBech32(token.token).prefix).toBe("terra")
      expect(token.decimals).toBe(6)
      expect(peer[token.token]).toBeUndefined()
      expect(token.source).toBe("wallet-supplement")
      expect(token.verificationStatus).toBeUndefined()
      expect(token.decimalsVerified).toBeUndefined()
      expect(sanitizeAssetIconUrl(token.icon)).toBe(token.icon)
    }
    expect(Object.keys(registry)).toEqual([existing])
  })

  it("does not replace registry/launch entries, list ticker collisions, or mask a registry outage", () => {
    expect(walletCw20Directory("lunc", {}, {})).toEqual({})
    const token = "terra1qqjukgt8ddhapd2tvwmzlzfz3ajzslmj9pjhanmf56t6tp502c7sd8uu0j"
    const preferred = { token, symbol: "WANC", decimals: 8 }
    expect(walletCw20Directory("lunc", { [token]: preferred }, {})[token]).toBe(preferred)
    expect(walletCw20Directory("lunc", registry, { [token]: preferred })[token]).toBe(preferred)
    expect(walletCw20Directory("lunc", registry, { [existing]: { token: existing, symbol: "WANC" } })[token]).toBeUndefined()
  })
})
