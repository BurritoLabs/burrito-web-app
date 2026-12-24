import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cacheNativeBalances, getCachedNativeBalances } from "../src/app/data/classic"

describe("wallet snapshot ownership and age", () => {
  const data = [{ denom: "uluna", amount: "12000000" }]
  const classic = "columbus-5"
  const terra = "phoenix-1"
  const now = 1780000000000
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value)
    } })
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it("isolates both address and chain, ignoring previous unscoped snapshots", () => {
    window.localStorage.setItem("burrito:native-balances:columbus-5:b", JSON.stringify({ data, updatedAt: now }))
    cacheNativeBalances("a", data, classic, now)
    expect(getCachedNativeBalances("b", classic)).toBeUndefined()
    expect(getCachedNativeBalances("a", terra)).toBeUndefined()
    expect(getCachedNativeBalances("a", classic)?.data).toEqual(data)
  })
  it("cannot revive old data by remounting, fetching out of order or clock skew", () => {
    cacheNativeBalances("a", data, terra, now)
    vi.setSystemTime(now + 500000)
    cacheNativeBalances("a", [], terra, now - 50)
    cacheNativeBalances("a", [], terra, now + 510000)
    expect(getCachedNativeBalances("a", terra)).toEqual({ data, updatedAt: now })
    vi.setSystemTime(now + 600001)
    cacheNativeBalances("a", data, terra, now)
    expect(getCachedNativeBalances("a", terra)).toBeUndefined()
  })
})
