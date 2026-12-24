import { formatUsdCompact } from "../utils/numberDisplay"
import type { Time } from "lightweight-charts"
import type { PairCandle, MarketPoolSnapshot } from "../data/market"
import {
  formatNumber,
  formatNumberNoRoundByNonZeroFractionDigits
} from "../utils/format"

export type Timeframe = "1h" | "24h" | "7d"

type VolumeFields = Pick<PairCandle, "volumeQuote" | "volumeKnown" | "volumeBase">
type Volume = { value: number; unit: "base" | "quote" }

const validAmount = (value?: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

export const readCandleVolume = (candle?: VolumeFields): Volume | undefined => {
  if (!candle) return
  if (candle.volumeKnown !== false && validAmount(candle.volumeQuote)) {
    return { value: candle.volumeQuote, unit: "quote" }
  }
  if (validAmount(candle.volumeBase)) return { value: candle.volumeBase, unit: "base" }
}

export const formatVolumeAmount = (value: number) =>
  value > 0 && value < 0.01 ? formatChartAxisPrice(value) : formatNumber(value, 2)

const compactVolume = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 })

export const formatVolumeWithUnit = (value: number, symbol: string) =>
  `${value >= 1000 ? compactVolume.format(value) : formatVolumeAmount(value)} ${symbol}`

export const indexedPoolVolume = (
  snapshot: MarketPoolSnapshot["observedVolume"], tf: Timeframe,
  base: string, quote: string, now = Date.now()
): Volume | undefined => {
  const value = snapshot?.amounts[tf]
  if (!snapshot || !validAmount(value) || !Number.isFinite(snapshot.asOf) ||
    now - snapshot.asOf > 120_000 || now - snapshot.asOf < -5_000) return
  if (snapshot.base === base && snapshot.quote === quote) return { value, unit: "quote" }
  if (snapshot.base === quote && snapshot.quote === base) return { value, unit: "base" }
}

// Use the same time window and price the same side of a pair in list and detail.
// A fresh observation with no USD rate is still useful in its original units.
export const indexedVolumeMetric = <T extends { key: string; symbol: string }>(
  snapshot: MarketPoolSnapshot["observedVolume"], tf: Timeframe, base: T, quote: T,
  getPrice: (asset: T) => number | undefined, now: number
) => {
  const indexed = indexedPoolVolume(snapshot, tf, base.key, quote.key, now)
  if (!indexed) return
  const asset = indexed.unit === "base" ? base : quote
  const price = getPrice(asset)
  const usd = price !== undefined && price > 0 && Number.isFinite(indexed.value * price)
    ? indexed.value * price : undefined
  return { usd, indexedLabel: usd === undefined
    ? formatVolumeWithUnit(indexed.value, asset.symbol) : formatUsdCompact(usd) }
}

export const formatCandleVolume = (candle?: VolumeFields) => {
  const volume = readCandleVolume(candle)
  return volume ? formatVolumeAmount(volume.value) : "--"
}

export const observedVolume = (candles: Array<VolumeFields & { bucketStart: number }>) => {
  let unit: Volume["unit"] | undefined
  let total = 0
  let complete = true
  const bars = new Map<number, number>()
  for (const candle of candles) {
    const volume = readCandleVolume(candle)
    if (!volume) {
      complete = false
      continue
    }
    if ((unit && unit !== volume.unit) || bars.has(candle.bucketStart)) return
    unit = volume.unit
    bars.set(candle.bucketStart, volume.value)
    total += volume.value
  }
  if (unit) return { unit, bars, total: complete && Number.isFinite(total) ? total : undefined }
}

export const poolVolumeUsd = (
  amounts: Record<string, number> | undefined,
  base: string, quote: string, baseUsd?: number, quoteUsd?: number
) => {
  if (!amounts) return
  for (const [key, usd] of [[`${base}|${quote}`, quoteUsd], [`${quote}|${base}`, baseUsd]] as const) {
    const amount = amounts[key]
    if (validAmount(amount) && validAmount(usd) && usd > 0 && Number.isFinite(amount * usd)) return amount * usd
  }
}

export const TIMEFRAME_BUCKET_MS: Record<Timeframe, number> = {
  "1h": 60 * 1000,
  "24h": 30 * 60 * 1000,
  "7d": 2 * 60 * 60 * 1000
}

export const TIMEFRAME_LOOKBACK_BUCKETS: Record<Timeframe, number> = {
  "1h": 60,
  "24h": 48,
  "7d": 84
}

export const MIN_CANDLES_FOR_CHART: Record<Timeframe, number> = {
  "1h": 20,
  "24h": 12,
  "7d": 18
}

// Whitespace marks elapsed time only. Keep it out of OHLC, stats and volume.
export const chartTimeSlots = (candles: PairCandle[], timeframe: Timeframe, now = Date.now()) => {
  const step = TIMEFRAME_BUCKET_MS[timeframe]
  const end = Math.floor(now / step) * step
  const count = TIMEFRAME_LOOKBACK_BUCKETS[timeframe]
  const byTime = new Map(candles.map(candle => [candle.bucketStart, candle]))
  return Array.from({ length: count }, (_, index) => {
    const bucketStart = end - (count - index - 1) * step
    return { bucketStart, candle: byTime.get(bucketStart) }
  })
}

export const formatUsdNoRound = (value: number) => {
  return `$${formatNumberNoRoundByNonZeroFractionDigits(value, 4)}`
}

const roundChartDisplayValue = (value: number, significantDigits = 12) =>
  Number.isFinite(value) && value !== 0
    ? Number(value.toPrecision(significantDigits))
    : value

export const formatAxisPrice = (value: number) => {
  const rounded = roundChartDisplayValue(value)
  if (rounded !== 0 && Math.abs(rounded) < 1e-18) return rounded.toExponential(4)
  return formatNumberNoRoundByNonZeroFractionDigits(rounded, 8, 18)
}

export const chartPriceMinMove = (prices: number[]) => {
  const smallest = prices.reduce(
    (min, price) => Number.isFinite(price) && price > 0 ? Math.min(min, price) : min,
    Number.POSITIVE_INFINITY
  )
  if (!Number.isFinite(smallest)) return 1e-8
  return 10 ** Math.max(-30, Math.floor(Math.log10(smallest)) - 4)
}

export const formatChartAxisPrice = (value: number) => {
  if (!Number.isFinite(value)) return String(value)
  // Keep compact chart labels legible; raw candles and the detailed tooltip retain full precision.
  const rounded = roundChartDisplayValue(value, 6)
  if (rounded !== 0 && Math.abs(rounded) < 1e-18) return rounded.toExponential(4)

  const abs = Math.abs(rounded)
  if (abs >= 1_000) return formatNumber(rounded, 0)
  return formatNumberNoRoundByNonZeroFractionDigits(rounded, 8, 18)
}

// The space reserved for volume can extend the spot axis below zero. Keep
// tick positions intact without labelling that space as negative prices.
export const formatSpotPriceTicks = (ticks: number[]) => {
  const span = ticks.reduce((max, tick) => Number.isFinite(tick) ? Math.max(max, Math.abs(tick)) : max, 0)
  const zeroTolerance = span * Number.EPSILON * 8
  return ticks.map(tick => Number.isFinite(tick) && tick > zeroTolerance ? formatChartAxisPrice(tick) : "")
}

export const formatChartAxisUsd = (value: number, quoteUsd?: number) => {
  if (quoteUsd === undefined) return formatChartAxisPrice(value)
  const usdValue = roundChartDisplayValue(value * quoteUsd, 10)
  if (!Number.isFinite(usdValue)) return String(usdValue)

  const sign = usdValue < 0 ? "-" : ""
  const abs = Math.abs(usdValue)
  if (abs > 0 && abs < 1e-18) return `${sign}$${abs.toExponential(4)}`
  const body =
    abs >= 1_000
      ? formatNumber(abs, 0)
      : formatNumberNoRoundByNonZeroFractionDigits(abs, 8, 18)

  return `${sign}$${body}`
}

export const formatChartDetailUsd = (value: number) => {
  if (!Number.isFinite(value)) return String(value)
  const sign = value < 0 ? "-" : ""
  const abs = Math.abs(value)
  return `${sign}$${formatNumberNoRoundByNonZeroFractionDigits(abs, 4, 12)}`
}

export const formatChartUsdPerBase = (
  value: number,
  quoteUsd?: number,
  baseSymbol?: string
) => {
  if (quoteUsd === undefined) return "--"
  const formatted = formatChartDetailUsd(value * quoteUsd)
  if (!baseSymbol) return formatted
  return `≈ ${formatted} per ${baseSymbol}`
}

export const formatTradeTime = (timestamp: number) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date(timestamp))

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
]

export const formatChartTime = (timestampMs: number, tf: Timeframe) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: tf === "1h" ? undefined : "short",
    day: tf === "1h" ? undefined : "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(timestampMs)) + " UTC"

export const formatChartTickTime = (
  timestampSeconds: number,
  tf: Timeframe,
  tickMarkType: number,
  tickMarkTypeEnum: {
    DayOfMonth: number
    Month: number
    Year: number
  }
) => {
  const date = new Date(timestampSeconds * 1000)
  if (Number.isNaN(date.getTime())) return ""

  const month = MONTH_SHORT[date.getUTCMonth()] ?? ""
  const day = String(date.getUTCDate()).padStart(2, "0")
  const hours = String(date.getUTCHours()).padStart(2, "0")
  const minutes = String(date.getUTCMinutes()).padStart(2, "0")

  if (tf === "1h") return `${hours}:${minutes}`

  if (tf === "24h") {
    if (
      tickMarkType === tickMarkTypeEnum.DayOfMonth ||
      tickMarkType === tickMarkTypeEnum.Month ||
      tickMarkType === tickMarkTypeEnum.Year
    ) {
      return `${month} ${day}`
    }
    return `${hours}:${minutes}`
  }

  if (tickMarkType === tickMarkTypeEnum.Year) {
    return `${month} ${day}, ${date.getUTCFullYear()}`
  }

  return `${month} ${day}`
}

export const resolveChartEventTime = (time: Time): number | null => {
  if (typeof time === "number") return time * 1000
  if (typeof time === "string") {
    const parsed = Date.parse(time)
    return Number.isFinite(parsed) ? parsed : null
  }

  const parsed = Date.UTC(time.year, time.month - 1, time.day)
  return Number.isFinite(parsed) ? parsed : null
}

export const formatTradePrice = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return "--"
  return formatNumberNoRoundByNonZeroFractionDigits(value, 5)
}

export const formatTradeAmount = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return "--"
  return formatNumberNoRoundByNonZeroFractionDigits(value, 4)
}
