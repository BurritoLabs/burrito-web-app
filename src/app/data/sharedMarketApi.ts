import { BURRITO_MARKET_API_URL } from "../config/externalServices"
import { throwIfRequestAborted, withRequestDeadline } from "./requestDeadline"

type SharedCandle = {
  time?: number
  open?: number
  high?: number
  low?: number
  close?: number
  volume?: number
  tradeCount?: number
}

type SharedCandleResponse = {
  chain?: string
  pair?: string
  interval?: string
  baseDecimals?: number
  quoteDecimals?: number
  baseDecimalsVerified?: boolean
  quoteDecimalsVerified?: boolean
  base?: string
  quote?: string
  status?: "ok" | "limited" | "unavailable"
  candles?: SharedCandle[]
  limitations?: string[]
}

export type SharedPairCandle = {
  bucketStart: number
  open: number
  high: number
  low: number
  close: number
  volumeQuote: number
  volumeKnown?: boolean
  volumeBase?: number
}

const activationRequested = new Set<string>()

export const requestSharedPairActivation = async (
  chainId: string,
  pairAddress: string
) => {
  const normalizedChainId = chainId.trim()
  const normalized = pairAddress.trim().toLowerCase()
  const activationKey = `${normalizedChainId}:${normalized}`
  if (
    !BURRITO_MARKET_API_URL ||
    !normalizedChainId ||
    !normalized ||
    activationRequested.has(activationKey)
  ) {
    return false
  }
  activationRequested.add(activationKey)
  try {
    const response = await fetch(`${BURRITO_MARKET_API_URL}/v1/market/activate`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ chain: normalizedChainId, pair: normalized }),
      signal: AbortSignal.timeout(8_000)
    })
    return response.status === 202
  } catch {
    activationRequested.delete(activationKey)
    return false
  }
}

const normalizeAssetId = (value: string) => {
  const normalized = value.trim().toLowerCase()
  if (normalized.startsWith("native:")) return normalized.slice("native:".length)
  if (normalized.startsWith("cw20:")) return normalized.slice("cw20:".length)
  return normalized
}

export const sharedIntervalForBucketMs = (bucketMs: number) => {
  const intervals = new Map<number, string>([
    [60_000, "1m"],
    [5 * 60_000, "5m"],
    [15 * 60_000, "15m"],
    [30 * 60_000, "30m"],
    [60 * 60_000, "1h"],
    [2 * 60 * 60_000, "2h"],
    [4 * 60 * 60_000, "4h"],
    [24 * 60 * 60_000, "1d"]
  ])
  return intervals.get(bucketMs)
}

export const normalizeSharedCandles = ({
  payload,
  leftAssetKey,
  rightAssetKey,
  leftDecimals,
  rightDecimals
}: {
  payload: SharedCandleResponse
  leftAssetKey: string
  rightAssetKey: string
  leftDecimals?: number
  rightDecimals?: number
}): SharedPairCandle[] => {
  if (!Array.isArray(payload.candles) || payload.status === "unavailable" ||
    payload.baseDecimalsVerified === false || payload.quoteDecimalsVerified === false) return []
  const left = normalizeAssetId(leftAssetKey)
  const right = normalizeAssetId(rightAssetKey)
  const base = normalizeAssetId(payload.base ?? "")
  const quote = normalizeAssetId(payload.quote ?? "")
  const direct = base === left && quote === right
  const reverse = base === right && quote === left
  if (!left || !right || left === right || (!direct && !reverse)) return []
  const baseDecimals = direct ? leftDecimals : rightDecimals
  const quoteDecimals = direct ? rightDecimals : leftDecimals
  if ((baseDecimals !== undefined && payload.baseDecimals !== undefined && payload.baseDecimals !== baseDecimals) ||
    (quoteDecimals !== undefined && payload.quoteDecimals !== undefined && payload.quoteDecimals !== quoteDecimals)) return []

  return payload.candles
    .map((candle): SharedPairCandle | null => {
      if (!candle || typeof candle !== "object") return null
      const bucketStart = Number(candle.time) * 1000
      const open = Number(candle.open)
      const high = Number(candle.high)
      const low = Number(candle.low)
      const close = Number(candle.close)
      const volumeQuote = typeof candle.volume === "number" ? candle.volume : NaN
      const volumeKnown = Number.isFinite(volumeQuote) && volumeQuote >= 0
      if (
        !Number.isSafeInteger(bucketStart) || bucketStart <= 0 ||
        (candle.tradeCount !== undefined && (!Number.isSafeInteger(candle.tradeCount) || candle.tradeCount <= 0)) ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close) ||
        open <= 0 ||
        high <= 0 ||
        low <= 0 ||
        close <= 0 || high < Math.max(open, close) || low > Math.min(open, close) ||
        (reverse && !Number.isFinite(1 / low))
      ) return null

      if (direct) {
        return { bucketStart, open, high, low, close,
          volumeQuote: volumeKnown ? volumeQuote : 0,
          ...(volumeKnown ? {} : { volumeKnown: false }) }
      }

      return {
        bucketStart,
        open: 1 / open,
        high: 1 / low,
        low: 1 / high,
        close: 1 / close,
        // The original quote is now the base. Inverting the closing price
        // cannot recover the amount traded on the other side of this bar.
        volumeQuote: 0,
        volumeKnown: false,
        ...(volumeKnown ? { volumeBase: volumeQuote } : {})
      }
    })
    .filter((candle): candle is SharedPairCandle => candle !== null)
    .sort((a, b) => a.bucketStart - b.bucketStart)
}

export const fetchSharedPairCandles = async ({
  chainId,
  pairAddress,
  leftAssetKey,
  rightAssetKey,
  leftDecimals,
  rightDecimals,
  bucketMs,
  maxCandles,
  signal
}: {
  chainId: string
  pairAddress: string
  leftAssetKey: string
  rightAssetKey: string
  leftDecimals?: number
  rightDecimals?: number
  bucketMs: number
  maxCandles: number
  signal?: AbortSignal
}) => {
  throwIfRequestAborted(signal)
  const interval = sharedIntervalForBucketMs(bucketMs)
  const normalizedChainId = chainId.trim()
  if (!BURRITO_MARKET_API_URL || !normalizedChainId || !interval) return []

  const params = new URLSearchParams({
    chain: normalizedChainId,
    pair: pairAddress,
    interval,
    limit: String(Math.max(1, Math.min(5000, maxCandles))),
    // LIMIT applies in storage order: ascending would return the oldest bars
    // in the index, not the most recent chart window. Normalize below restores
    // ascending timestamps for the chart renderer after selecting latest bars.
    order: "desc"
  })

  try {
    const payload = await withRequestDeadline(async (requestSignal) => {
      const response = await fetch(`${BURRITO_MARKET_API_URL}/v1/market/candles?${params}`, {
        headers: { Accept: "application/json" },
        signal: requestSignal
      })
      if (!response.ok) return null
      return await response.json() as SharedCandleResponse
    }, { signal, timeoutMs: 4_000 })
    throwIfRequestAborted(signal)
    if (!payload || payload.chain !== normalizedChainId ||
      payload.pair?.toLowerCase() !== pairAddress.toLowerCase() || payload.interval !== interval) return []
    if (payload.status === "unavailable") {
      if (payload.limitations?.includes("candles_not_indexed")) {
        void requestSharedPairActivation(normalizedChainId, pairAddress)
      }
      return []
    }
    return normalizeSharedCandles({ payload, leftAssetKey, rightAssetKey, leftDecimals, rightDecimals })
  } catch {
    throwIfRequestAborted(signal)
    return []
  }
}
