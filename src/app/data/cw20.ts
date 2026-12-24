import { useQuery } from "@tanstack/react-query"
import type { Cw20Token } from "./terraAssets"
import { fetchWithEndpointFallback } from "./endpointFallback"
import { withInFlightAssetRequest } from "./assetMetadataRequests"
import { readLocalStorageValue, writeLocalStorageValue } from "../utils/safeStorage"
import { isTerraAddress } from "../utils/assetIdentity"
import { getActiveAppChainRuntime } from "../activeChain"

export type Cw20Balance = Cw20Token & {
  address: string
  balance: string
}

type Cw20BalanceOptions = {
  forceContracts?: string[]
}

const CACHE_TTL = 30 * 60 * 1000
const ACTIVE_BALANCE_CACHE_TTL = 30 * 24 * 60 * 60 * 1000
const SUPPLY_CACHE_TTL = 15 * 60 * 1000
const BALANCE_CACHE_VERSION = "v2"
const SINGLE_BALANCE_CACHE_VERSION = "v1"
const ACTIVE_BALANCE_CACHE_VERSION = "v1"
const BALANCE_FETCH_ATTEMPTS = 2
const BALANCE_FETCH_RETRY_DELAY_MS = 200
const BALANCE_FETCH_CONCURRENCY = 8

const isCw20Balance = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9]{1,39}$/.test(value) &&
  BigInt(value) <= 340282366920938463463374607431768211455n

type Cw20ChainScope = {
  chainId: string
  lcd: string
}

const getCw20ChainScope = (): Cw20ChainScope => {
  const { chain } = getActiveAppChainRuntime()
  return { chainId: chain.chainId, lcd: chain.lcd }
}

const delay = (ms: number) =>
  new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, ms)
  })

const loadCachePayload = (key: string, ttl = CACHE_TTL) => {
  if (typeof window === "undefined") return undefined
  const cached = readLocalStorageValue(key)
  if (!cached) return undefined
  try {
    const parsed = JSON.parse(cached) as { ts: number; data: Record<string, string> }
    if (!Number.isFinite(parsed?.ts) || parsed.ts > Date.now() || Date.now() - parsed.ts > ttl ||
      !parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

const loadCache = (key: string, ttl = CACHE_TTL) => loadCachePayload(key, ttl)?.data

const saveCache = (key: string, data: Record<string, string>) => {
  if (typeof window === "undefined") return
  try {
    writeLocalStorageValue(key, JSON.stringify({ ts: Date.now(), data }))
  } catch {
    // Ignore storage failures in private browsing or low-storage mobile contexts.
  }
}

type SingleBalanceCache = {
  ts: number
  balance: string
}

const normalizeAddress = (address: string | undefined) =>
  address?.trim().toLowerCase() ?? ""

const normalizeContract = (contract: string | undefined) =>
  contract?.trim().toLowerCase() ?? ""

const buildSingleBalanceCacheKey = (
  address: string,
  contract: string,
  chainId: string
) =>
  `cw20balance-single:${SINGLE_BALANCE_CACHE_VERSION}:${address
    .trim()
    .toLowerCase()}:${chainId}:${contract.trim().toLowerCase()}`

const loadSingleBalanceCache = (
  address: string | undefined,
  contract: string,
  chainId: string
): SingleBalanceCache | undefined => {
  if (!address || typeof window === "undefined") return undefined
  try {
    const cached = window.localStorage.getItem(
      buildSingleBalanceCacheKey(address, contract, chainId)
    )
    if (!cached) return undefined
    const parsed = JSON.parse(cached) as SingleBalanceCache
    if (
      !isCw20Balance(parsed.balance) ||
      !Number.isFinite(parsed.ts) || parsed.ts > Date.now() ||
      Date.now() - parsed.ts > CACHE_TTL
    ) {
      return undefined
    }
    return parsed
  } catch {
    return undefined
  }
}

const saveSingleBalanceCache = (
  address: string | undefined,
  contract: string,
  balance: string | undefined,
  chainId: string
) => {
  if (!address || !contract || balance === undefined || typeof window === "undefined") {
    return
  }
  try {
    writeLocalStorageValue(
      buildSingleBalanceCacheKey(address, contract, chainId),
      JSON.stringify({ ts: Date.now(), balance })
    )
  } catch {
    // Ignore storage failures; focused live balance fetching still works.
  }
}

const buildActiveBalanceCacheKey = (address: string, chainId: string) =>
  `cw20balance-active:${ACTIVE_BALANCE_CACHE_VERSION}:${address
    .trim()
    .toLowerCase()}:${chainId}`

export const loadActiveBalanceContracts = (
  address: string | undefined,
  chainId: string
) => {
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress || typeof window === "undefined") return []
  try {
    const cached = window.localStorage.getItem(
      buildActiveBalanceCacheKey(normalizedAddress, chainId)
    )
    if (!cached) return []
    const parsed = JSON.parse(cached) as { ts: number; contracts: string[] }
    if (
      !Number.isFinite(parsed.ts) || parsed.ts > Date.now() ||
      !Array.isArray(parsed.contracts) ||
      Date.now() - parsed.ts > ACTIVE_BALANCE_CACHE_TTL
    ) {
      return []
    }
    return parsed.contracts.map(normalizeContract).filter(Boolean)
  } catch {
    return []
  }
}

const saveActiveBalanceContracts = (
  address: string | undefined,
  balances: Record<string, string>,
  chainId: string
) => {
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress || typeof window === "undefined") return
  const active = new Set(loadActiveBalanceContracts(normalizedAddress, chainId))
  Object.entries(balances).forEach(([contractRaw, balance]) => {
    const contract = normalizeContract(contractRaw)
    if (!contract) return
    if (Number(balance) > 0) {
      active.add(contract)
      return
    }
    active.delete(contract)
  })
  const contracts = Array.from(active)
  try {
    writeLocalStorageValue(
      buildActiveBalanceCacheKey(normalizedAddress, chainId),
      JSON.stringify({ ts: Date.now(), contracts })
    )
  } catch {
    // Ignore storage failures; the full whitelist scan remains the source of truth.
  }
}

export const getCachedCw20ContractBalances = (
  address: string | undefined,
  contracts: string[],
  scope = getCw20ChainScope()
) => {
  const entries = contracts
    .map((contract) => contract.trim().toLowerCase())
    .filter(Boolean)
    .map((contract) => {
      const cached = loadSingleBalanceCache(address, contract, scope.chainId)
      return cached ? ([contract, cached] as const) : undefined
    })
    .filter(
      (entry): entry is readonly [string, SingleBalanceCache] => Boolean(entry)
    )

  if (!entries.length) return undefined

  return {
    data: Object.fromEntries(
      entries.map(([contract, cached]) => [contract, cached.balance])
    ) as Record<string, string>,
    updatedAt: Math.min(...entries.map(([, cached]) => cached.ts))
  }
}

const buildWhitelistSignature = (whitelist: Record<string, Cw20Token>) => {
  const keys = Object.keys(whitelist)
    .map((key) => key.trim().toLowerCase())
    .filter(Boolean)
    .sort()

  let hash = 0
  for (const key of keys) {
    for (let index = 0; index < key.length; index += 1) {
      hash = (hash * 33 + key.charCodeAt(index)) >>> 0
    }
  }

  return `${keys.length}:${hash.toString(16)}`
}

export const includeActiveCw20Contracts = (
  whitelist: Record<string, Cw20Token>,
  contracts: string[]
) => {
  const result = { ...whitelist }
  contracts.forEach((contractRaw) => {
    const contract = normalizeContract(contractRaw)
    if (!contract || !isTerraAddress(contract) || result[contract]) return
    const symbol = `CW20-${contract.slice(6, 12).toUpperCase()}`
    result[contract] = {
      token: contract,
      symbol,
      name: symbol,
      decimals: 6
    }
  })
  return result
}

const buildBalanceCacheKey = (
  address: string,
  whitelist: Record<string, Cw20Token>,
  chainId: string
) =>
  `cw20balance:${BALANCE_CACHE_VERSION}:${address}:${chainId}:${buildWhitelistSignature(
    whitelist
  )}`

const mapCw20BalanceResults = (
  results: Record<string, string>,
  whitelist: Record<string, Cw20Token>
) =>
  Object.entries(results).map(([token, balance]) => ({
    ...whitelist[token],
    address: token,
    balance
  }))

const queryCw20Balance = async (
  address: string,
  contract: string,
  lcd: string
): Promise<{ balance: string; invalid?: boolean } | undefined> => {
  const query = btoa(JSON.stringify({ balance: { address } }))

  for (let attempt = 0; attempt < BALANCE_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const res = await fetchWithEndpointFallback(
        `${lcd}/cosmwasm/wasm/v1/contract/${contract}/smart/${query}`
      )

      if (!res.ok) {
        const message = await res.text()
        if (message.includes("no such contract")) {
          return { balance: "0", invalid: true }
        }
      } else {
        const data = (await res.json()) as { data?: { balance?: unknown } }
        // CW20 balances are Uint128 strings. A malformed success response is a
        // failed read, not evidence that the holding has disappeared.
        if (isCw20Balance(data?.data?.balance)) return { balance: data.data.balance }
      }

      if (attempt < BALANCE_FETCH_ATTEMPTS - 1) {
        await delay(BALANCE_FETCH_RETRY_DELAY_MS)
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error ?? "")
      if (message.includes("no such contract")) {
        return { balance: "0", invalid: true }
      }
      if (attempt < BALANCE_FETCH_ATTEMPTS - 1) {
        await delay(BALANCE_FETCH_RETRY_DELAY_MS)
      }
    }
  }

  return undefined
}

const fetchCw20BalanceResult = (address: string, contract: string, scope: Cw20ChainScope) =>
  withInFlightAssetRequest(scope.chainId, JSON.stringify(["cw20-balance", scope.lcd, address, contract]),
    () => queryCw20Balance(address, contract, scope.lcd))

export const fetchCw20Balances = async (
  address: string,
  whitelist: Record<string, Cw20Token>,
  options: Cw20BalanceOptions = {},
  scope = getCw20ChainScope()
) => {
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress) return []

  const active = new Set(loadActiveBalanceContracts(normalizedAddress, scope.chainId))
  const effectiveWhitelist = includeActiveCw20Contracts(whitelist, [...active])

  const forceContracts = new Set(
    (options.forceContracts ?? [])
      .map(normalizeContract)
      .filter(Boolean)
  )
  const cacheKey = buildBalanceCacheKey(
    normalizedAddress,
    effectiveWhitelist,
    scope.chainId
  )
  const invalidKey = `cw20invalid:${scope.chainId}`
  const cached = getCachedCw20Balances(normalizedAddress, effectiveWhitelist, scope)
  // Expire negative results per contract: opening another account or a
  // different list must not indefinitely renew an earlier node's 404.
  const invalidContracts: Record<string, string> = {}
  for (const [key, stamp] of Object.entries(loadCache(invalidKey) ?? {})) {
    const age = Date.now() - Number(stamp)
    if (age >= 0 && age < CACHE_TTL) invalidContracts[key] = stamp
  }

  const results: Record<string, string> = Object.fromEntries(
    (cached?.data ?? []).map((token) => [token.address, token.balance])
  )
  const freshResults: Record<string, string> = {}
  const entries = Object.entries(effectiveWhitelist).filter(([contract]) => {
    const normalized = contract.toLowerCase()
    if (forceContracts.has(normalized) || active.has(normalized)) return true
    if (invalidContracts[normalized]) return false
    return true
  })
  const limit = BALANCE_FETCH_CONCURRENCY
  let index = 0

  const workers = Array.from({ length: Math.min(limit, entries.length) }, async () => {
    while (index < entries.length) {
      const current = index
      index += 1
      const [contractRaw] = entries[current]
      const contract = contractRaw.toLowerCase()
      const result = await fetchCw20BalanceResult(
        normalizedAddress,
        contract,
        scope
      )
      if (!result) continue
      if (result.invalid) {
        // A stale endpoint may not know a recently deployed contract. This
        // is not a real zero and must not erase prior holdings or renew them.
        if (active.has(contract) || forceContracts.has(contract) || BigInt(results[contract] ?? "0") > 0n) continue
        invalidContracts[contract] = String(Date.now())
        continue
      }
      delete invalidContracts[contract]
      results[contract] = result.balance
      freshResults[contract] = result.balance
    }
  })

  await Promise.all(workers)

  if (entries.length && !Object.keys(freshResults).length) {
    throw new Error("Failed to fetch CW20 balances")
  }
  // Aggregate snapshots have one timestamp. Only write one when every listed
  // token was actually read; partial scans must not renew failed old balances.
  if (Object.keys(freshResults).length === Object.keys(effectiveWhitelist).length) {
    saveCache(cacheKey, freshResults)
  }
  saveCache(invalidKey, invalidContracts)
  Object.entries(freshResults).forEach(([contract, balance]) => {
    saveSingleBalanceCache(normalizedAddress, contract, balance, scope.chainId)
  })
  saveActiveBalanceContracts(normalizedAddress, freshResults, scope.chainId)

  return mapCw20BalanceResults(results, effectiveWhitelist)
}

export const getCachedCw20Balances = (
  address: string | undefined,
  whitelist: Record<string, Cw20Token>,
  scope = getCw20ChainScope()
) => {
  if (!address) return undefined
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress) return undefined
  const effectiveWhitelist = includeActiveCw20Contracts(
    whitelist,
    loadActiveBalanceContracts(normalizedAddress, scope.chainId)
  )
  if (!Object.keys(effectiveWhitelist).length) return undefined
  const payload = loadCachePayload(
    buildBalanceCacheKey(normalizedAddress, effectiveWhitelist, scope.chainId)
  )
  const data: Record<string, string> = {}
  const timestamps: number[] = []
  Object.keys(effectiveWhitelist).forEach((contract) => {
    const cachedSingle = loadSingleBalanceCache(
      normalizedAddress,
      contract,
      scope.chainId
    )
    if (cachedSingle && (!payload || !isCw20Balance(payload.data[contract]) ||
      cachedSingle.ts >= payload.ts)) {
      data[contract] = cachedSingle.balance
      timestamps.push(cachedSingle.ts)
    } else if (payload && isCw20Balance(payload.data[contract])) {
      data[contract] = payload.data[contract]
      timestamps.push(payload.ts)
    }
  })

  if (!Object.keys(data).length) return undefined
  return {
    data: mapCw20BalanceResults(data, effectiveWhitelist),
    updatedAt: Math.min(...timestamps)
  }
}

export const fetchCw20Balance = async (
  address: string,
  contract: string,
  scope = getCw20ChainScope()
) => {
  const normalizedAddress = address.trim()
  const normalizedContract = contract.trim().toLowerCase()
  if (!normalizedAddress || !normalizedContract) return "0"

  const result = await fetchCw20BalanceResult(
    normalizedAddress,
    normalizedContract,
    scope
  )
  if (!result || result.invalid) {
    throw new Error(`Failed to fetch CW20 balance for ${normalizedContract}`)
  }
  saveSingleBalanceCache(
    normalizedAddress,
    normalizedContract,
    result.balance,
    scope.chainId
  )
  saveActiveBalanceContracts(
    normalizedAddress,
    { [normalizedContract]: result.balance },
    scope.chainId
  )
  return result.balance
}

export const useCw20Balances = (
  address: string | undefined,
  whitelist?: Record<string, Cw20Token>,
  options: Cw20BalanceOptions = {}
) => {
  const scope = getCw20ChainScope()
  const whitelistSignature = buildWhitelistSignature(whitelist ?? {})
  const forceSignature = (options.forceContracts ?? [])
    .map((contract) => contract.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(",")
  const cachedBalances = getCachedCw20Balances(address, whitelist ?? {}, scope)

  return useQuery({
    queryKey: [
      "cw20-balances",
      scope.chainId,
      address,
      whitelistSignature,
      forceSignature
    ],
    queryFn: () => fetchCw20Balances(address ?? "", whitelist ?? {}, options, scope),
    enabled: Boolean(address && whitelist && (
      Object.keys(whitelist).length || loadActiveBalanceContracts(address, scope.chainId).length
    )),
    initialData: cachedBalances?.data,
    initialDataUpdatedAt: cachedBalances?.updatedAt,
    staleTime: forceSignature ? 30_000 : 2 * 60_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false
  })
}

export type Cw20SupplyInfo = {
  totalSupply: string
  decimals: number
  units: number
}

export const getCw20SupplyUnitsForDecimals = (
  supply: Cw20SupplyInfo | undefined,
  priceDecimals: number
) => supply?.decimals === priceDecimals ? supply.units : undefined

const parseCw20Supply = (
  totalSupply: unknown,
  decimals: unknown
): Cw20SupplyInfo | undefined => {
  // CW20 TokenInfoResponse supplies Uint128 + u8. Do not infer precision from
  // registry metadata or turn a malformed upstream value into a real zero.
  if (
    typeof totalSupply !== "string" || !/^[0-9]{1,39}$/.test(totalSupply) ||
    BigInt(totalSupply) > 340282366920938463463374607431768211455n ||
    typeof decimals !== "number" || !Number.isInteger(decimals) ||
    decimals < 0 || decimals > 255
  ) return undefined
  return { totalSupply, decimals, units: Number(totalSupply) / 10 ** decimals }
}

const buildCw20SupplyCacheKey = (contract: string, scope: Cw20ChainScope) =>
  `cw20supply-token:v2:${scope.chainId}:${scope.lcd}:${contract}`

const loadCw20SupplyCache = (contract: string, scope: Cw20ChainScope) => {
  try {
    const raw = readLocalStorageValue(buildCw20SupplyCacheKey(contract, scope))
    if (!raw) return undefined
    const cached = JSON.parse(raw) as {
      ts?: unknown; data?: { totalSupply?: unknown; decimals?: unknown }
    } | null
    const now = Date.now()
    if (!cached || typeof cached.ts !== "number" || !Number.isFinite(cached.ts) ||
      cached.ts < 0 || cached.ts > now || now - cached.ts >= SUPPLY_CACHE_TTL) return undefined
    // Recompute approximate display units from validated raw fields; never trust
    // a stored converted number. v1/batch caches can contain guessed decimals.
    return parseCw20Supply(cached.data?.totalSupply, cached.data?.decimals)
  } catch {
    return undefined
  }
}

const saveCw20SupplyCache = (
  contract: string,
  data: Cw20SupplyInfo,
  scope: Cw20ChainScope
) => {
  if (typeof window === "undefined") return
  try {
    writeLocalStorageValue(
      buildCw20SupplyCacheKey(contract, scope),
      JSON.stringify({ ts: Date.now(), data: { totalSupply: data.totalSupply, decimals: data.decimals } })
    )
  } catch {
    // Ignore storage failures in private browsing or low-storage mobile contexts.
  }
}

export const fetchCw20Supplies = async (
  contracts: string[],
  _whitelist: Record<string, Cw20Token>,
  scope = getCw20ChainScope()
) => {
  const unique = Array.from(
    new Set(
      contracts
        .map((contract) => contract.trim().toLowerCase())
        .filter(Boolean)
    )
  )
  if (!unique.length) return {}

  const results: Record<string, Cw20SupplyInfo> = {}
  unique.forEach((contract) => {
    const individual = loadCw20SupplyCache(contract, scope)
    if (individual) results[contract] = individual
  })

  const missing = unique.filter((contract) => !results[contract])
  if (!missing.length) return results

  let index = 0
  const limit = 4

  const workers = Array.from({ length: Math.min(limit, missing.length) }, async () => {
    while (index < missing.length) {
      const current = index
      index += 1
      const contract = missing[current]
      try {
        const query = btoa(JSON.stringify({ token_info: {} }))
        const url = `${scope.lcd}/cosmwasm/wasm/v1/contract/${contract}/smart/${query}`
        const data = await withInFlightAssetRequest(
          scope.chainId,
          url,
          async () => {
            const response = await fetchWithEndpointFallback(url)
            if (!response.ok) return undefined
            return (await response.json()) as {
              data?: { total_supply?: unknown; decimals?: unknown }
            } | null
          }
        )
        const tokenInfo = data?.data
        const supply = parseCw20Supply(tokenInfo?.total_supply, tokenInfo?.decimals)
        if (!supply) continue
        results[contract] = supply
        saveCw20SupplyCache(contract, supply, scope)
      } catch {
        // Ignore per-contract failure.
      }
    }
  })

  await Promise.all(workers)

  return results
}

export const useCw20Supplies = (
  contracts: string[],
  whitelist?: Record<string, Cw20Token>
) => {
  const scope = getCw20ChainScope()
  const normalized = Array.from(
    new Set(contracts.map((contract) => contract.trim().toLowerCase()).filter(Boolean))
  ).sort()

  return useQuery({
    queryKey: ["cw20-supplies", scope.chainId, scope.lcd, normalized.join(",")],
    queryFn: () => fetchCw20Supplies(normalized, whitelist ?? {}, scope),
    enabled: normalized.length > 0,
    staleTime: SUPPLY_CACHE_TTL
  })
}
