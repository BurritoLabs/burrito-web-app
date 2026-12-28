import {
  BURRITO_REGISTRY_API_URL,
  COINPAPRIKA_LUNA_URL,
  COINPAPRIKA_LUNC_URL,
  COINPAPRIKA_USTC_URL
} from "../config/externalServices"

type PriceEntry = {
  usd: number
  usd_1h_change?: number
  usd_24h_change?: number
  usd_7d_change?: number
  usd_market_cap?: number
}
export type PriceMap = Partial<Record<"luna" | "lunc" | "ustc", PriceEntry>> & {
  _meta?: { asOf: number; stale: boolean }
}

const PRICE_CACHE_KEY = "burritoPriceCache"
const PRICE_CACHE_TTL_MS = 5 * 60 * 1000
const PRICE_REFRESH_AGE_MS = PRICE_CACHE_TTL_MS - 30_000
const MAX_SERVER_CLOCK_LEAD_MS = 5_000
const MAX_DEVICE_CLOCK_SKEW_MS = 30_000
const PROVIDER_TIMEOUT_MS = 5_000
const keys = ["luna", "lunc", "ustc"] as const
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const priceEntry = (value: unknown): PriceEntry | undefined => {
  const row = record(value)
  const usd = finite(row.usd)
  // Missing/invalid quotes must remain unavailable, never appear as zero dollars.
  if (usd === undefined || usd <= 0) return undefined
  const marketCap = finite(row.usd_market_cap)
  return {
    usd,
    usd_1h_change: finite(row.usd_1h_change),
    usd_24h_change: finite(row.usd_24h_change),
    usd_7d_change: finite(row.usd_7d_change),
    usd_market_cap: marketCap !== undefined && marketCap >= 0 ? marketCap : undefined
  }
}

const priceMap = (value: unknown, origin: "server" | "cache"): PriceMap => {
  const source = record(value)
  const result: PriceMap = {}
  if (source._meta !== undefined) {
    const meta = record(source._meta)
    const asOf = finite(meta.asOf)
    // A phone slightly behind the server must not discard a fresh snapshot.
    // Never give a quote extra lifetime, or accept a future timestamp from disk.
    const now = Date.now()
    const lead = origin === "server" ? MAX_SERVER_CLOCK_LEAD_MS : 0
    if (asOf === undefined || asOf <= 0 || asOf > now + lead ||
      now - asOf >= PRICE_CACHE_TTL_MS || typeof meta.stale !== "boolean") return {}
    result._meta = { asOf: Math.min(asOf, now), stale: meta.stale }
  }
  for (const key of keys) {
    const entry = priceEntry(source[key])
    if (entry) result[key] = entry
  }
  return result
}
const complete = (prices: PriceMap) => keys.every((key) => prices[key])

export const getCachedPrices = (): { ts: number; data: PriceMap } | undefined => {
  if (typeof window === "undefined") return undefined
  try {
    const raw = window.localStorage.getItem(PRICE_CACHE_KEY)
    if (!raw) return undefined
    const parsed = record(JSON.parse(raw))
    const ts = finite(parsed.ts)
    const age = ts === undefined ? NaN : Date.now() - ts
    if (ts === undefined || age < 0 || age >= PRICE_CACHE_TTL_MS) return undefined
    const data = priceMap(parsed.data, "cache")
    // A partial cache must not suppress a new attempt to obtain missing assets.
    return complete(data) ? { ts: Math.min(ts, data._meta?.asOf ?? ts), data } : undefined
  } catch {
    // Restricted browser storage must not prevent a network price request.
    return undefined
  }
}

const setCachedPrices = (data: PriceMap) => {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(PRICE_CACHE_KEY, JSON.stringify({ ts: data._meta?.asOf ?? Date.now(), data }))
  } catch {
    // Prices remain usable when storage is disabled or full.
  }
}

const requestJson = async (url: string, stop?: AbortSignal): Promise<unknown> => {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  stop?.addEventListener("abort", cancel, { once: true })
  const timeout = globalThis.setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`Price request failed: ${response.status}`)
    // Keep the timeout alive while reading the response body, not just the headers.
    return await response.json()
  } finally {
    globalThis.clearTimeout(timeout)
    stop?.removeEventListener("abort", cancel)
  }
}

const paprikaEntry = (value: unknown) => {
  const usd = record(record(record(value).quotes).USD)
  return priceEntry({
    usd: usd.price,
    usd_1h_change: usd.percent_change_1h,
    usd_24h_change: usd.percent_change_24h,
    usd_7d_change: usd.percent_change_7d,
    usd_market_cap: usd.market_cap
  })
}

const readSharedPrices = async (value: unknown): Promise<PriceMap> => {
  const received = Date.now()
  const source = record(value)
  const meta = record(source._meta)
  const asOf = finite(meta.asOf)
  if (asOf === undefined || asOf <= received + MAX_SERVER_CLOCK_LEAD_MS) {
    return priceMap(value, "server")
  }
  // Confirm a slow device independently. Never trust the quote's own clock,
  // change device time, or adjust timestamps read from local storage.
  if (asOf > received + MAX_DEVICE_CLOCK_SKEW_MS || typeof meta.stale !== "boolean" ||
      typeof location === "undefined" || location.protocol !== "https:") return {}
  const response = await fetch("/", {
    method: "HEAD", credentials: "omit", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(1_200)
  })
  const end = Date.now()
  const date = Date.parse(response.headers.get("date") ?? "")
  const minOffset = date - end
  const maxOffset = date + 1_000 - received // HTTP Date has whole-second precision.
  if (!response.ok || Number(response.headers.get("age")) !== 0 || !Number.isFinite(date) ||
      end < received || end - received > 1_200 || minOffset <= MAX_SERVER_CLOCK_LEAD_MS ||
      maxOffset > MAX_DEVICE_CLOCK_SKEW_MS || asOf > received + minOffset + MAX_SERVER_CLOCK_LEAD_MS) return {}
  // Bound freshness at the original receipt time, accounting for the full round trip.
  return priceMap({
    ...source, _meta: { ...meta, asOf: Math.min(received, asOf - maxOffset) }
  }, "server")
}

const loadPrices = async (): Promise<PriceMap> => {
  const result: PriceMap = {}
  // Standard builds must still prefer our shared cache when no override is set.
  // The existing Vite proxy keeps localhost origins out of the production API.
  const service = BURRITO_REGISTRY_API_URL ||
    (import.meta.env.DEV ? "/burrito-api" : "https://api.burrito.money")
  try {
    const shared = await readSharedPrices(await requestJson(`${service}/v1/finder/prices?display=1`))
    // Never mix a delayed quote with live fallback assets.
    if (!shared._meta?.stale || complete(shared)) Object.assign(result, shared)
  } catch { /* Continue with public providers. */ }
  if (complete(result)) {
    setCachedPrices(result)
    return result
  }

  const base = import.meta.env.DEV ? "/coingecko" : "https://api.coingecko.com/api/v3"
  const ids = "terra-luna-2,terra-luna,terraclassicusd,terrausd"
  const simpleUrl = `${base}/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`
  const providers = [COINPAPRIKA_LUNA_URL, COINPAPRIKA_LUNC_URL, COINPAPRIKA_USTC_URL]
  const simpleIds = ["terra-luna-2", "terra-luna", "terraclassicusd"]
  // Give the single batch request a head start. A slow batch must not hold
  // back independent quotes, and late responses must not replace fresh prices.
  const stop = new AbortController()
  const fill = (key: typeof keys[number], entry?: PriceEntry) => {
    if (!entry || result[key]) return
    result[key] = entry
    if (complete(result)) stop.abort()
  }
  const batch = requestJson(simpleUrl, stop.signal).then(value => {
    const simple = record(value)
    keys.forEach((key, index) => fill(key, priceEntry(simple[simpleIds[index]])
      ?? (key === "ustc" ? priceEntry(simple.terrausd) : undefined)))
  }, () => undefined)
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined
  await Promise.race([batch, new Promise<void>(resolve => {
    timer = globalThis.setTimeout(resolve, 350)
  })])
  globalThis.clearTimeout(timer)
  if (!complete(result)) {
    await Promise.allSettled([batch, ...keys.map(async (key, index) => {
      if (!result[key]) fill(key, paprikaEntry(await requestJson(providers[index], stop.signal)))
    })])
  }

  if (!complete(result)) {
    try {
      const rows = await requestJson(`${base}/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=1h,24h,7d&sparkline=false`)
      const byId = new Map((Array.isArray(rows) ? rows : []).map((row: unknown) => [record(row).id, record(row)]))
      keys.forEach((key, index) => {
        if (result[key]) return
        const row = byId.get(simpleIds[index]) ?? (key === "ustc" ? byId.get("terrausd") : undefined)
        const entry = priceEntry({
          usd: row?.current_price,
          usd_1h_change: row?.price_change_percentage_1h_in_currency,
          usd_24h_change: row?.price_change_percentage_24h,
          usd_7d_change: row?.price_change_percentage_7d_in_currency,
          usd_market_cap: row?.market_cap
        })
        if (entry) result[key] = entry
      })
    } catch { /* Keep any valid fresh provider results. */ }
  }
  if (!keys.some((key) => result[key])) throw new Error("Current prices are unavailable")
  // Never combine expired prices with fresh ones or renew the old cache timestamp.
  setCachedPrices(result)
  return result
}

let pending: Promise<PriceMap> | undefined
// Explicit retries bypass local storage, while still sharing concurrent requests.
export const refreshPrices = (): Promise<PriceMap> => {
  if (!pending) pending = loadPrices().finally(() => { pending = undefined })
  return pending
}

export const fetchPrices = (): Promise<PriceMap> => {
  const cached = getCachedPrices()
  if (cached && !cached.data._meta?.stale && Date.now() - cached.ts < PRICE_REFRESH_AGE_MS) {
    // Fallback providers can omit metadata. Retain their original local read
    // time instead of letting each query mount renew the five-minute window.
    return Promise.resolve(cached.data._meta ? cached.data : {
      ...cached.data, _meta: { asOf: cached.ts, stale: false }
    })
  }
  // Both chains use the same global USD prices but have different React Query keys.
  return refreshPrices()
}

// Navigation must not restart the lifetime of an existing quote. Leave room
// for a slow upstream, but don't hot-loop if it keeps returning the same data.
export const priceRefreshOptions = {
  staleTime: 60_000,
  refetchOnWindowFocus: "always" as const,
  refetchInterval: ({ state }: {
    state: { data?: PriceMap; dataUpdatedAt: number; error: unknown }
  }) => {
    const { data, error, dataUpdatedAt } = state
    if (error || !data || !complete(data) || data._meta?.stale) return 60_000
    const asOf = data._meta?.asOf ?? dataUpdatedAt
    return Math.max(15_000, asOf + PRICE_REFRESH_AGE_MS - Date.now())
  }
}
