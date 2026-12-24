import { describe, expect, it } from "vitest"
import { formatUsdCompact } from "../src/app/utils/numberDisplay"
import {
  chartPriceMinMove,
  formatAxisPrice,
  formatChartAxisPrice,
  formatChartAxisUsd,
  formatSpotPriceTicks
} from "../src/app/market/pairChart"
import { chartTimeSlots, formatCandleVolume, indexedPoolVolume, observedVolume, poolVolumeUsd } from "../src/app/market/pairChart"

describe("compact market values", () => {
  it("promotes rounded amounts to the next unit without overstating smaller values", () => {
    expect(formatUsdCompact(999_499)).toBe("$999k")
    expect(formatUsdCompact(999_500)).toBe("$1m")
    expect(formatUsdCompact(999_999_999)).toBe("$1b")
    expect(formatUsdCompact(-999.999)).toBe("-$1k")
    expect(formatUsdCompact(Infinity)).toBe("--")
  })
})

describe("observed pair volume", () => {
  it("requires matching assets and recent indexed volume, including the reversed direction", () => {
    const entry = { base: "uusd", quote: "uluna", amounts: { "24h": 1200 }, asOf: 1_000_000 }
    expect(indexedPoolVolume(entry, "24h", "uluna", "uusd", 1_000_000)).toEqual({ unit: "base", value: 1200 })
    expect(indexedPoolVolume(entry, "24h", "uusd", "uluna", 1_000_000)).toEqual({ unit: "quote", value: 1200 })
    expect(indexedPoolVolume(entry, "24h", "uluna", "other", 1_000_000)).toBeUndefined()
    expect(indexedPoolVolume(entry, "24h", "uluna", "uusd", 1_120_001)).toBeUndefined()
    expect(indexedPoolVolume(entry, "7d", "uluna", "uusd", 1_000_000)).toBeUndefined()
  })
  const bar = { open: 2, high: 3, low: 1, close: 1, bucketStart: 60_000,
    volumeQuote: 0, volumeKnown: false, volumeBase: 0.000001 }
  it("uses elapsed minutes without drawing a fake bar or counting gaps", () => {
    const candles = [bar, { ...bar, bucketStart: 180_000, volumeBase: 2 }]
    const slots = chartTimeSlots(candles, "1h", 3_600_000)
    expect(slots).toHaveLength(60)
    expect(slots[1]).toEqual({ bucketStart: 120_000, candle: undefined })
    expect(slots.filter(slot => slot.candle)).toHaveLength(2)
    expect(observedVolume(candles)).toMatchObject({ unit: "base", total: 2.000001 })
    expect(formatCandleVolume(bar)).toBe("0.000001")
  })
  it("does not sum unknown, duplicate, mixed-unit or overflowing volumes", () => {
    const next = { ...bar, bucketStart: 120_000 }
    expect(observedVolume([bar, { ...next, volumeBase: undefined }])?.total).toBeUndefined()
    expect(observedVolume([bar, bar])).toBeUndefined()
    expect(observedVolume([bar, { ...next, volumeKnown: true }])).toBeUndefined()
    expect(observedVolume([bar, next].map(c => ({ ...c, volumeBase: Number.MAX_VALUE })))?.total).toBeUndefined()
    expect(formatCandleVolume({ ...bar, volumeBase: -1 })).toBe("--")
    expect(formatCandleVolume({ ...bar, volumeBase: 0 })).toBe("0")
  })
  it("uses only the corresponding asset's USD rate and never double counts both directions", () => {
    const reverse = { "uusd|uluna": 500 }
    expect(poolVolumeUsd(reverse, "uluna", "uusd", 0.01, 5)).toBe(5)
    expect(poolVolumeUsd(reverse, "uluna", "uusd", undefined, 5)).toBeUndefined()
    expect(poolVolumeUsd({ ...reverse, "uluna|uusd": 0 }, "uluna", "uusd", 0.01, 5)).toBe(0)
    expect(poolVolumeUsd({ "uusd|uluna": -1 }, "uluna", "uusd", 1, 1)).toBeUndefined()
  })
})

describe("pair chart small-price display", () => {
  it("hides non-price tick labels beneath the DO/LUNC chart without shifting ticks", () => {
    const ticks = [0.000012, 0.000002, 3.3881e-21, 0, -3.3881e-21, -0.000002]
    expect(formatSpotPriceTicks(ticks)).toEqual(["0.000012", "0.000002", "", "", "", ""])
  })

  it("preserves real tiny spot prices and suppresses invalid scale labels", () => {
    expect(formatSpotPriceTicks([NaN, Infinity, 1.23e-20, 2.46e-20])).toEqual(["", "", "1.2300e-20", "2.4600e-20"])
    expect(formatSpotPriceTicks([])).toEqual([])
  })

  it("distinguishes unavailable quote volume from a genuinely observed zero", () => {
    expect(formatCandleVolume({ volumeQuote: 0, volumeKnown: false })).toBe("--")
    expect(formatCandleVolume({ volumeQuote: 0 })).toBe("0")
    expect(formatCandleVolume({ volumeQuote: NaN })).toBe("--")
    expect(formatCandleVolume()).toBe("--")
  })
  it("keeps meaningful digits for sub-cent and very small prices", () => {
    expect(formatAxisPrice(0.000000000123456)).toBe("0.000000000123456")
    expect(formatChartAxisPrice(0.000000000123456)).toBe("0.000000000123456")
    expect(formatChartAxisUsd(0.000000000123456, 2)).toBe("$0.000000000246912")
    expect(formatAxisPrice(1.23e-20)).toBe("1.2300e-20")
  })

  it("rounds floating-point artifacts without collapsing distinct axis ticks", () => {
    expect(formatAxisPrice(1 + 24 * 0.00001 + 0.00001)).toBe("1.00025")
    expect(formatChartAxisPrice(0.99999)).toBe("0.99999")
    expect(formatChartAxisUsd(1 + 24 * 0.00001 + 0.00001, 1)).toBe("$1.00025")
  })

  it("sets chart precision relative to observed prices", () => {
    expect(chartPriceMinMove([0.000000000123, 0.000000000124])).toBe(1e-14)
    expect(chartPriceMinMove([0, Number.NaN])).toBe(1e-8)
  })

  it("keeps axis and OHLC readouts compact without changing detailed candle precision", () => {
    expect(formatChartAxisPrice(0.0058970065703)).toBe("0.00589701")
    expect(formatAxisPrice(0.0058970065703)).toBe("0.0058970065703")
  })
})
