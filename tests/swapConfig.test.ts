import { afterEach, describe, expect, it, vi } from "vitest"
import { swapFeeBps, swapInputAmounts } from "../src/app/swap/platformFee"
import { buildSwapRevenueDistribution } from "../src/app/revenue/feeDistribution"
import {
  DEFAULT_SLIPPAGE_BPS,
  FALLBACK_GAS_CW20_FEE,
  FALLBACK_GAS_CW20_SWAP,
  SWAP_FALLBACK_GAS_ADJUSTMENT,
  SWAP_GAS_ADJUSTMENT,
  SWAP_MEMO
} from "../src/app/config/swapConfig"

describe("swap transaction settings", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("only uses the legacy rate inside an old native host, never an arbitrary bridge rate", () => {
    expect(swapFeeBps()).toBe(50n)
    for (const rate of [undefined, 20, 30, "50", 100]) {
      vi.stubGlobal("window", { BurritoNative: { version: 1, request: vi.fn(), swapFeeBps: rate } })
      expect(swapFeeBps("burrito-native")).toBe(20n)
      expect(swapFeeBps()).toBe(20n)
      expect(swapFeeBps("burrito-extension")).toBe(50n)
      expect(swapFeeBps("keplr-mobile")).toBe(50n)
      expect(swapFeeBps("keplr")).toBe(50n)
    }
    vi.stubGlobal("window", { BurritoNative: { version: 1, request: vi.fn(), swapFeeBps: 50 } })
    expect(swapFeeBps("burrito-native")).toBe(50n)
    expect(DEFAULT_SLIPPAGE_BPS).toBe(50n)
  })

  it.each([
    [199n, 0n], [200n, 1n], [3999n, 19n], [4000n, 20n],
    [1_000_000_000n, 5_000_000n], [900719925474099399n, 4503599627370496n]
  ])("deducts the platform fee once from %s base units", (input, expected) => {
    const { fee, offer } = swapInputAmounts(input, swapFeeBps("keplr"))
    expect(fee).toBe(expected)
    expect(fee + offer).toBe(input)
    for (const chainKey of ["lunc", "luna"] as const) {
      const { split, networkRewardFee } = buildSwapRevenueDistribution({
        asset: { type: "native", denom: "uluna" }, chainKey, amount: fee, sender: "terra1sender"
      })
      expect(split.collector).toBe(expected - 3n * (expected / 20n))
      expect(networkRewardFee).toBe(chainKey === "luna" ? expected / 20n : 0n)
    }
    const cw20 = buildSwapRevenueDistribution({
      asset: { type: "cw20", contract: "terra1contract" }, chainKey: "lunc", amount: fee, sender: "terra1sender"
    })
    expect(cw20.split.collector).toBe(fee)
    expect(cw20.messages.length).toBe(fee === 0n ? 0 : 1)
  })

  it("uses an ASCII memo that wallets cannot double-escape", () => {
    expect(SWAP_MEMO).toBe("Swapped via Burrito Swap")
    expect(SWAP_MEMO).not.toContain("\\u")
  })

  it("keeps enough gas headroom for multi-message fee distributions", () => {
    expect(SWAP_GAS_ADJUSTMENT).toBeGreaterThanOrEqual(1.6)
    expect(SWAP_FALLBACK_GAS_ADJUSTMENT).toBeGreaterThanOrEqual(1.25)
  })

  it("does not fall back to the known-underfunded 525k CW20 fee route", () => {
    const fallbackGas = Math.ceil(
      (FALLBACK_GAS_CW20_SWAP + FALLBACK_GAS_CW20_FEE) *
        SWAP_FALLBACK_GAS_ADJUSTMENT
    )

    expect(fallbackGas).toBeGreaterThanOrEqual(1_000_000)
    expect(fallbackGas).not.toBe(525_000)
  })
})
