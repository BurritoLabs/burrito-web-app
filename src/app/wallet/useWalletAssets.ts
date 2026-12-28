import { useCallback, useEffect, useMemo } from "react"
import { priceRefreshOptions } from "../data/prices"
import { useQuery } from "@tanstack/react-query"
import { CLASSIC_DENOMS } from "../chain"
import { useAppChain } from "../appChainContext"
import {
  fetchBalances,
  fetchFxRates,
  fetchPrices,
  fetchSwapRates,
  getCachedNativeBalances,
  cacheNativeBalances,
  getCachedFxRates,
  getCachedPrices,
  type CoinBalance
} from "../data/classic"
import { useCw20Balances } from "../data/cw20"
import { walletCw20Directory } from "./walletCw20Directory"
import { useDexEstimatedPrices, useDirectAnchorDexPrices } from "../data/dexPrices"
import { fetchMarketDexPairs, fetchMarketPools } from "../data/market"
import {
  fetchLaunchRegistryLaunches,
  isLaunchRegistryConfigured
} from "../launchpad/registry"
import {
  useCw20Whitelist,
  useResolvedCw20Whitelist,
  useResolvedNativeWhitelist,
  useResolvedIbcWhitelist
} from "../data/terraAssets"
import { toUnitAmount } from "../utils/format"
import { readAssetDecimals, resolveNativeMarketDecimals } from "../data/assetPrecision"
import { walletUnitAmount, walletValueAtPrice, walletValueFromSwaprate, walletOracleUsdPrice, walletCw20Financials } from "./walletAssetMath"
import {
  formatNativeSymbol,
  resolveNativeAssetIdentity
} from "../utils/assetIdentity"
import {
  buildClassicNativeIconCandidates,
  buildCw20IconCandidates,
  buildIbcAssetIconCandidates
} from "../utils/assetIcons"

export type WalletAssetRow = {
  kind: "native" | "ibc" | "cw20"
  denom: string
  symbol: string
  name: string
  decimals?: number
  amount: string
  balanceReadOnly?: boolean
  price?: number
  change?: number
  value?: number
  chainCount: number
  whitelisted: boolean
  isBuyable: boolean
  iconCandidates: string[]
  provenanceLabel?: string
  originChainId?: string
  issuer?: string
  transport?: string
}

export type WalletTokenCatalogItem = {
  key: string
  symbol: string
  name?: string
  iconCandidates: string[]
}

const isWalletAssetRow = (
  row: WalletAssetRow | undefined
): row is WalletAssetRow => Boolean(row)

const formatWalletDenom = (denom: string, isClassic?: boolean) => {
  if (!denom) return ""
  if (denom === "uluna") return isClassic ? "LUNC" : "LUNA"
  if (denom === "uusd") return isClassic ? "USTC" : "USD"
  return formatNativeSymbol(denom)
}

const buildWalletIconCandidates = ({
  icon,
  denom,
  symbol,
  isClassic,
  fallback
}: {
  icon?: string
  denom: string
  symbol?: string
  isClassic: boolean
  fallback?: string
}) => {
  const iconDenom = symbol || (denom === "uluna" ? "LUNC" : formatWalletDenom(denom, false))
  if (fallback === "/system/ibc.svg") {
    return buildIbcAssetIconCandidates([icon], fallback, { symbol })
  }

  return buildClassicNativeIconCandidates({
    denom,
    symbol: symbol || (isClassic ? formatWalletDenom(denom, true) : iconDenom),
    primaryIcon: icon,
    fallback
  })
}

const shouldSwapForDisplay = ({
  leftId,
  rightId,
  leftIsUstc,
  rightIsLunc,
}: {
  leftId: string
  rightId: string
  leftIsUstc: boolean
  rightIsLunc: boolean
}) => {
  const leftIsCw20 = leftId.startsWith("cw20:")
  const rightIsCw20 = rightId.startsWith("cw20:")

  if (leftIsCw20 !== rightIsCw20) {
    return !leftIsCw20 && rightIsCw20
  }

  if (leftIsUstc && rightIsLunc) return true

  return false
}

const sortByValueDesc = (
  a: { value?: number; amount: string; decimals?: number; symbol: string },
  b: { value?: number; amount: string; decimals?: number; symbol: string }
) => {
  const aHasValue = a.value !== undefined
  const bHasValue = b.value !== undefined

  if (aHasValue !== bHasValue) {
    return aHasValue ? -1 : 1
  }

  if (aHasValue && bHasValue) {
    const aValue = a.value ?? 0
    const bValue = b.value ?? 0
    if (aValue === bValue) {
      return a.symbol.localeCompare(b.symbol)
    }
    return bValue - aValue
  }

  const aAmount = walletUnitAmount(a.amount, a.decimals)
  const bAmount = walletUnitAmount(b.amount, b.decimals)
  if (aAmount === undefined || bAmount === undefined) {
    if (aAmount !== undefined) return -1
    if (bAmount !== undefined) return 1
    return a.symbol.localeCompare(b.symbol)
  }
  if (aAmount === bAmount) {
    return a.symbol.localeCompare(b.symbol)
  }
  return bAmount - aAmount
}

const normalizeWalletAssetKey = (assetKey: string) => {
  if (!assetKey) return assetKey
  const trimmed = assetKey.trim()
  const raw = trimmed.startsWith("native:")
    ? trimmed.slice("native:".length)
    : trimmed.startsWith("cw20:")
      ? trimmed.slice("cw20:".length)
      : trimmed
  if (raw.startsWith("ibc/")) {
    return `ibc/${raw.slice(4).toUpperCase()}`
  }
  return raw.toLowerCase()
}

const EMPTY_BALANCES: CoinBalance[] = []
export const useWalletAssets = (accountAddress?: string) => {
  const { chain, chainKey } = useAppChain()
  const isClassic = chainKey === "lunc"
  const { data: marketPairs = [] } = useQuery({
    queryKey: ["market", chain.chainId, "pairs"],
    queryFn: fetchMarketDexPairs,
    enabled: isClassic,
    staleTime: 10 * 60 * 1000,
    refetchInterval: 20 * 60 * 1000
  })

  const { data: marketPools = [] } = useQuery({
    queryKey: [
      "market",
      chain.chainId,
      "pools",
      marketPairs.map((pair) => pair.pair).join(",")
    ],
    queryFn: () => fetchMarketPools(marketPairs),
    enabled: isClassic && marketPairs.length > 0,
    staleTime: 2 * 60 * 1000,
    refetchInterval: 4 * 60 * 1000
  })

  const cachedNativeBalances = useMemo(
    () => getCachedNativeBalances(accountAddress, chain.chainId),
    [accountAddress, chain.chainId]
  )
  const balancesQuery = useQuery({
    queryKey: ["wallet", chain.chainId, "balances", accountAddress],
    queryFn: () => fetchBalances(accountAddress ?? ""),
    enabled: Boolean(accountAddress),
    initialData: cachedNativeBalances?.data,
    initialDataUpdatedAt: cachedNativeBalances?.updatedAt,
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 6000),
    staleTime: 60_000,
    refetchOnMount: "always",
    refetchOnReconnect: true,
    refetchOnWindowFocus: true
  })
  const balances = balancesQuery.data ?? EMPTY_BALANCES
  const hasBalanceSnapshot = balancesQuery.data !== undefined
  const isBalanceLoading =
    Boolean(accountAddress) && !hasBalanceSnapshot && (balancesQuery.isFetching || balancesQuery.isPaused)
  const isBalanceError =
    Boolean(accountAddress) && !hasBalanceSnapshot && balancesQuery.isError

  useEffect(() => {
    cacheNativeBalances(accountAddress, balancesQuery.data, chain.chainId, balancesQuery.dataUpdatedAt)
  }, [accountAddress, balancesQuery.data, chain.chainId, balancesQuery.dataUpdatedAt])

  const cachedPrices = useMemo(() => getCachedPrices(), [])
  const { data: prices } = useQuery({
    queryKey: ["prices", chain.chainId],
    queryFn: fetchPrices,
    ...priceRefreshOptions,
    initialData: cachedPrices?.data,
    initialDataUpdatedAt: cachedPrices?.ts
  })

  const cachedFxRates = useMemo(() => getCachedFxRates(), [])
  const { data: fxRates } = useQuery({
    queryKey: ["fx-rates"],
    queryFn: fetchFxRates,
    staleTime: 12 * 60 * 60 * 1000,
    refetchInterval: 12 * 60 * 60 * 1000,
    initialData: cachedFxRates?.data,
    initialDataUpdatedAt: cachedFxRates?.ts
  })

  const { data: swapRates = [] } = useQuery({
    queryKey: [
      "swaprates",
      chain.chainId,
      CLASSIC_DENOMS.ustc.coinMinimalDenom
    ],
    queryFn: () => fetchSwapRates(CLASSIC_DENOMS.ustc.coinMinimalDenom),
    enabled: isClassic,
    staleTime: 300_000
  })
  const swapRateMap = useMemo(
    () => new Map(swapRates.map((item) => [item.denom, Number(item.swaprate)])),
    [swapRates]
  )

  const cw20WhitelistQuery = useCw20Whitelist()
  const { data: cw20WhitelistBase = {} } = cw20WhitelistQuery
  const { data: launchpadCw20Contracts = [] } = useQuery({
    queryKey: ["wallet", chain.chainId, "launchpad-cw20-contracts"],
    queryFn: async () => {
      if (!isLaunchRegistryConfigured()) return []
      const launches = await fetchLaunchRegistryLaunches()
      return Array.from(
        new Set(
          launches
            .map((launch) => launch.token_contract?.trim().toLowerCase())
            .filter((contract): contract is string => Boolean(contract))
        )
      )
    },
    enabled: isLaunchRegistryConfigured(),
    staleTime: 5 * 60 * 1000
  })
  const { data: launchpadCw20Whitelist = {} } =
    useResolvedCw20Whitelist(launchpadCw20Contracts)
  const cw20BalanceWhitelist = useMemo(
    () => walletCw20Directory(chainKey, cw20WhitelistBase, launchpadCw20Whitelist),
    [chainKey, cw20WhitelistBase, launchpadCw20Whitelist]
  )
  const nativeDenoms = useMemo(
    () =>
      balances
        .map((coin) => coin.denom)
        .filter((denom) => !denom.startsWith("ibc/")),
    [balances]
  )
  const { data: nativeWhitelist = {} } = useResolvedNativeWhitelist(nativeDenoms)
  const ibcDenoms = useMemo(
    () =>
      balances
        .map((coin) => coin.denom)
        .filter((denom) => denom.startsWith("ibc/")),
    [balances]
  )
  const { data: ibcWhitelist } = useResolvedIbcWhitelist(ibcDenoms)
  const cw20BalancesQuery = useCw20Balances(
    accountAddress,
    cw20BalanceWhitelist,
    { forceContracts: launchpadCw20Contracts, showLastKnown: true }
  )
  const { data: cw20BalancesBase = [] } = cw20BalancesQuery
  const resolvedCw20Contracts = useMemo(
    () =>
      Array.from(
        new Set(
          cw20BalancesBase
            .filter((token) => Number(token.balance) > 0)
            .map((token) => token.address.toLowerCase())
        )
      ),
    [cw20BalancesBase]
  )
  // The token list combines bank IBC balances and independently queried CW20s.
  // A disabled CW20 query may just be waiting for its registry.
  const tokenQueryFailed = Boolean(accountAddress && (
    isBalanceError || cw20WhitelistQuery.isError || cw20BalancesQuery.isError
  ))
  const isTokenBalanceError = tokenQueryFailed ||
    cw20BalancesBase.some(token => token.lastKnown && Number(token.balance) > 0)
  // Initial data can cover only part of the directory. Keep showing those
  // amounts while the first scan runs, without interrupting routine refreshes.
  const waitingForCw20Balances = (cw20BalancesQuery.isFetching || cw20BalancesQuery.isPaused) &&
    (!cw20BalancesQuery.isFetched || !resolvedCw20Contracts.length)
  const isTokenBalanceLoading = Boolean(accountAddress && !isTokenBalanceError && (
    isBalanceLoading || cw20WhitelistQuery.isPending || waitingForCw20Balances
  ))
  const tokenBalancesIncomplete = isTokenBalanceLoading || isTokenBalanceError
  const { data: cw20Whitelist = cw20WhitelistBase } =
    useResolvedCw20Whitelist(resolvedCw20Contracts)
  const cw20Balances = useMemo(
    () =>
      cw20BalancesBase.map((token) => {
        const contract = token.address.toLowerCase()
        const entry = cw20BalanceWhitelist[contract]
        const resolved = cw20Whitelist[contract]
        return {
          ...token,
          ...resolved,
          icon: resolved?.icon ?? (resolved && resolved.symbol !== token.symbol ? undefined : token.icon),
          supplemental: entry?.source === "wallet-supplement"
        }
      }),
    [cw20BalancesBase, cw20Whitelist, cw20BalanceWhitelist]
  )

  const dexAssetMetas = useMemo(() => {
    const map = new Map<string, number>()

    balances.forEach((coin) => {
      if (Number(coin.amount) <= 0) return
      const decimals = resolveNativeMarketDecimals(coin.denom, nativeWhitelist, ibcWhitelist ?? {})
      if (decimals !== undefined) map.set(coin.denom, decimals)
    })

    cw20Balances.forEach((token) => {
      if (Number(token.balance) <= 0) return
      const decimals = readAssetDecimals(token.decimals)
      if (decimals !== undefined) map.set(token.address, decimals)
    })

    return Array.from(map.entries()).map(([key, decimals]) => ({
      key,
      decimals
    }))
  }, [balances, cw20Balances, ibcWhitelist, nativeWhitelist])

  const { data: dexEstimatedPrices } = useDexEstimatedPrices(
    dexAssetMetas,
    isClassic
  )

  const getBalance = useMemo(() => {
    const map = new Map(balances.map((coin) => [coin.denom, coin.amount]))
    return (denom: string) => map.get(denom)
  }, [balances])

  const luncPrice = isClassic ? prices?.lunc?.usd : prices?.luna?.usd
  const ustcPrice = prices?.ustc?.usd
  const luncChange = isClassic
    ? prices?.lunc?.usd_24h_change
    : prices?.luna?.usd_24h_change
  const ustcChange = prices?.ustc?.usd_24h_change

  const marketUsdPriceByAsset = useMemo(() => {
    const getNativeUsdSeedPrice = (denom: string) => {
      if (resolveNativeMarketDecimals(denom, nativeWhitelist, ibcWhitelist ?? {}) === undefined) return undefined
      if (denom === CLASSIC_DENOMS.lunc.coinMinimalDenom) return luncPrice
      if (denom === CLASSIC_DENOMS.ustc.coinMinimalDenom) return ustcPrice
      if (denom.startsWith("ibc/")) return undefined

      const swaprate = swapRateMap.get(denom)
      const oraclePrice = walletOracleUsdPrice(denom,
        resolveNativeMarketDecimals(denom, nativeWhitelist, ibcWhitelist ?? {}),
        swaprate, ustcPrice, isClassic)
      if (oraclePrice !== undefined) return oraclePrice

      const lower = denom.toLowerCase()
      const fx =
        lower === "umnt" ? fxRates?.MNT : lower === "utwd" ? fxRates?.TWD : undefined
      if (!fx || ustcPrice === undefined) return undefined
      return fx * ustcPrice
    }

    const getDecimalsForAssetKey = (assetKey: string) => {
      const normalizedKey = normalizeWalletAssetKey(assetKey)
      if (
        normalizedKey === CLASSIC_DENOMS.lunc.coinMinimalDenom ||
        normalizedKey === CLASSIC_DENOMS.ustc.coinMinimalDenom
      ) {
        return 6
      }
      if (normalizedKey.startsWith("ibc/")) {
        const hash = normalizedKey.slice(4)
        return readAssetDecimals(ibcWhitelist?.[hash]?.decimals)
      }
      if (normalizedKey.startsWith("terra1")) {
        return readAssetDecimals(cw20Whitelist?.[normalizedKey]?.decimals)
      }
      return readAssetDecimals(nativeWhitelist[normalizedKey]?.decimals)
    }

    const poolEdges = marketPools
      .map((pool) => {
        const leftRaw = pool.poolAssets[0]
        const rightRaw = pool.poolAssets[1]
        if (!leftRaw || !rightRaw) return undefined

        const leftKey = normalizeWalletAssetKey(leftRaw.id)
        const rightKey = normalizeWalletAssetKey(rightRaw.id)
        const leftUnits = walletUnitAmount(leftRaw.amount, getDecimalsForAssetKey(leftRaw.id))
        const rightUnits = walletUnitAmount(rightRaw.amount, getDecimalsForAssetKey(rightRaw.id))

        if (
          !leftKey ||
          !rightKey ||
          leftUnits === undefined ||
          rightUnits === undefined ||
          !Number.isFinite(leftUnits) ||
          !Number.isFinite(rightUnits) ||
          leftUnits <= 0 ||
          rightUnits <= 0
        ) {
          return undefined
        }

        return { leftKey, rightKey, leftUnits, rightUnits }
      })
      .filter(
        (
          edge
        ): edge is {
          leftKey: string
          rightKey: string
          leftUnits: number
          rightUnits: number
        } => Boolean(edge)
      )

    const resolved = new Map<string, { price: number; liquidity: number }>()
    const seedNativeDenoms = new Set<string>([
      CLASSIC_DENOMS.lunc.coinMinimalDenom,
      CLASSIC_DENOMS.ustc.coinMinimalDenom
    ])
    marketPools.forEach((pool) => {
      pool.poolAssets.forEach((asset) => {
        if (asset.id.startsWith("native:")) {
          seedNativeDenoms.add(asset.id.slice("native:".length))
        }
      })
    })
    seedNativeDenoms.forEach((denom) => {
      const usdPrice = getNativeUsdSeedPrice(denom)
      if (usdPrice === undefined || !Number.isFinite(usdPrice) || usdPrice <= 0) return
      resolved.set(normalizeWalletAssetKey(denom), {
        price: usdPrice,
        liquidity: Number.POSITIVE_INFINITY
      })
    })

    const maxPasses = Math.max(4, poolEdges.length * 2)

    for (let pass = 0; pass < maxPasses; pass += 1) {
      let updated = false

      poolEdges.forEach(({ leftKey, rightKey, leftUnits, rightUnits }) => {
        const leftResolved = resolved.get(leftKey)
        const rightResolved = resolved.get(rightKey)

        if (leftResolved && !rightResolved) {
          const rightPrice = (leftUnits * leftResolved.price) / rightUnits
          const liquidity = leftUnits * leftResolved.price * 2
          if (Number.isFinite(rightPrice) && rightPrice > 0) {
            const current = resolved.get(rightKey)
            if (!current || liquidity > current.liquidity) {
              resolved.set(rightKey, { price: rightPrice, liquidity })
              updated = true
            }
          }
        }

        if (rightResolved && !leftResolved) {
          const leftPrice = (rightUnits * rightResolved.price) / leftUnits
          const liquidity = rightUnits * rightResolved.price * 2
          if (Number.isFinite(leftPrice) && leftPrice > 0) {
            const current = resolved.get(leftKey)
            if (!current || liquidity > current.liquidity) {
              resolved.set(leftKey, { price: leftPrice, liquidity })
              updated = true
            }
          }
        }
      })

      if (!updated) break
    }

    return Object.fromEntries(
      Array.from(resolved.entries()).map(([key, entry]) => [key, entry.price])
    ) as Record<string, number>
  }, [
    cw20Whitelist,
    fxRates?.MNT,
    fxRates?.TWD,
    ibcWhitelist,
    isClassic,
    luncPrice,
    marketPools,
    nativeWhitelist,
    swapRateMap,
    ustcPrice
  ])

  const unresolvedDexAssetMetas = useMemo(
    () =>
      dexAssetMetas.filter((item) => {
        const normalizedKey = normalizeWalletAssetKey(item.key)
        if (
          normalizedKey === CLASSIC_DENOMS.lunc.coinMinimalDenom ||
          normalizedKey === CLASSIC_DENOMS.ustc.coinMinimalDenom
        ) {
          return false
        }
        if (marketUsdPriceByAsset[normalizedKey] !== undefined) return false
        if (dexEstimatedPrices?.[normalizedKey] !== undefined) return false
        return true
      }),
    [dexAssetMetas, dexEstimatedPrices, marketUsdPriceByAsset]
  )

  const { data: directAnchorDexPrices } = useDirectAnchorDexPrices(
    unresolvedDexAssetMetas,
    isClassic
  )

  const resolveDexUsdValue = useCallback(
    (assetKey: string, amount: string, decimals?: number) => {
      if (readAssetDecimals(decimals) === undefined) return undefined
      const normalizedKey = normalizeWalletAssetKey(assetKey)

      const derivedUsdPrice = marketUsdPriceByAsset[normalizedKey]
      if (derivedUsdPrice !== undefined) {
        return walletValueAtPrice(amount, decimals, derivedUsdPrice)
      }

      const estimate =
        dexEstimatedPrices?.[normalizedKey] ?? directAnchorDexPrices?.[normalizedKey]
      if (!estimate) return undefined

      const quoteUsd =
        estimate.quoteDenom === CLASSIC_DENOMS.ustc.coinMinimalDenom ? ustcPrice : luncPrice
      if (quoteUsd === undefined) return undefined

      return walletValueAtPrice(amount, decimals, estimate.priceInQuote * quoteUsd)
    },
    [dexEstimatedPrices, directAnchorDexPrices, luncPrice, marketUsdPriceByAsset, ustcPrice]
  )

  const marketStyleChangeByAsset = useMemo(() => {
    const resolveAssetMeta = (assetId: string) => {
      if (assetId.startsWith("native:")) {
        const denom = assetId.slice(7)
        return {
          id: assetId,
          key: denom.startsWith("ibc/") ? `ibc/${denom.slice(4).toUpperCase()}` : denom.toLowerCase(),
          decimals: resolveNativeMarketDecimals(denom, nativeWhitelist, ibcWhitelist ?? {}),
          isLunc: denom === CLASSIC_DENOMS.lunc.coinMinimalDenom,
          isUstc: denom === CLASSIC_DENOMS.ustc.coinMinimalDenom
        }
      }

      const contract = assetId.startsWith("cw20:") ? assetId.slice(5).toLowerCase() : assetId
      return {
        id: `cw20:${contract}`,
        key: contract,
        decimals: readAssetDecimals(cw20Whitelist?.[contract]?.decimals),
        isLunc: false,
        isUstc: false
      }
    }

    const getAssetUsdPrice = (asset: ReturnType<typeof resolveAssetMeta>) => {
      if (asset.isLunc) return luncPrice
      if (asset.isUstc) return ustcPrice
      const derivedUsdPrice = marketUsdPriceByAsset[asset.key]
      if (derivedUsdPrice !== undefined) return derivedUsdPrice
      const estimate = dexEstimatedPrices?.[asset.key] ?? directAnchorDexPrices?.[asset.key]
      if (!estimate) return undefined
      const quoteUsd =
        estimate.quoteDenom === CLASSIC_DENOMS.ustc.coinMinimalDenom ? ustcPrice : luncPrice
      if (quoteUsd === undefined) return undefined
      return estimate.priceInQuote * quoteUsd
    }

    const getAssetChange = (asset: ReturnType<typeof resolveAssetMeta>) => {
      if (asset.isLunc) return luncChange
      if (asset.isUstc) return ustcChange
      return undefined
    }

    const byAsset = new Map<string, { change?: number; liquidity: number }>()

    marketPools.forEach((pool) => {
      const leftRaw = pool.poolAssets[0]
      const rightRaw = pool.poolAssets[1]
      if (!leftRaw || !rightRaw) return

      let left = resolveAssetMeta(leftRaw.id)
      let right = resolveAssetMeta(rightRaw.id)
      let leftAmount = walletUnitAmount(leftRaw.amount, left.decimals)
      let rightAmount = walletUnitAmount(rightRaw.amount, right.decimals)
      if (leftAmount === undefined || rightAmount === undefined) return

      if (
        shouldSwapForDisplay({
          leftId: left.id,
          rightId: right.id,
          leftIsUstc: left.isUstc,
          rightIsLunc: right.isLunc
        })
      ) {
        ;[left, right] = [right, left]
        ;[leftAmount, rightAmount] = [rightAmount, leftAmount]
      }

      if (leftAmount <= 0 || rightAmount <= 0) return

      const leftUsd = getAssetUsdPrice(left)
      const rightUsd = getAssetUsdPrice(right)
      const leftValue = leftUsd !== undefined ? leftUsd * leftAmount : undefined
      const rightValue = rightUsd !== undefined ? rightUsd * rightAmount : undefined
      const liquidity =
        leftValue !== undefined && rightValue !== undefined
          ? leftValue + rightValue
          : leftValue !== undefined
            ? leftValue * 2
            : rightValue !== undefined
              ? rightValue * 2
              : 0

      const baseChange = getAssetChange(left)
      const quoteChange = getAssetChange(right)
      let pairChange: number | undefined

      if (baseChange !== undefined && quoteChange !== undefined) {
        pairChange = ((1 + baseChange / 100) / (1 + quoteChange / 100) - 1) * 100
      } else if (baseChange !== undefined) {
        pairChange = baseChange
      } else if (quoteChange !== undefined) {
        pairChange = -quoteChange
      }

      if (pairChange === undefined || liquidity <= 0) return

      const current = byAsset.get(left.id)
      if (!current || liquidity > current.liquidity) {
        byAsset.set(left.id, { change: pairChange, liquidity })
      }
    })

    return byAsset
  }, [
    cw20Whitelist,
    dexEstimatedPrices,
    directAnchorDexPrices,
    ibcWhitelist,
    luncChange,
    luncPrice,
    marketUsdPriceByAsset,
    marketPools,
    nativeWhitelist,
    ustcChange,
    ustcPrice
  ])

  const assetRows = useMemo<WalletAssetRow[]>(() => {
    const calcValueFromSwaprate = (
      amount: string,
      denom: string,
      decimals: number | undefined,
      swaprate?: number
    ) => {
      return walletValueFromSwaprate(amount, denom, decimals, swaprate, ustcPrice, isClassic)
    }

    const calcFxFallback = (amount: string, decimals: number | undefined, denom?: string) => {
      if (!ustcPrice || !denom) return undefined
      const lower = denom.toLowerCase()
      const fx =
        lower === "umnt" ? fxRates?.MNT : lower === "utwd" ? fxRates?.TWD : undefined
      if (!fx) return undefined
      return walletValueAtPrice(amount, decimals, fx * ustcPrice)
    }

    const nativeRows = balances
      .filter((coin) => Number(coin.amount) > 0)
      .map((coin): WalletAssetRow => {
        const swaprate = swapRateMap.get(coin.denom)
        const nativeDecimals = resolveNativeMarketDecimals(coin.denom, nativeWhitelist, ibcWhitelist ?? {})
        const valueFromSwaprate =
          calcValueFromSwaprate(coin.amount, coin.denom, nativeDecimals, swaprate) ??
          calcFxFallback(coin.amount, nativeDecimals, coin.denom)

        if (coin.denom === CLASSIC_DENOMS.lunc.coinMinimalDenom) {
          const value =
            luncPrice !== undefined
              ? toUnitAmount(coin.amount, CLASSIC_DENOMS.lunc.coinDecimals) * luncPrice
              : valueFromSwaprate ??
                resolveDexUsdValue(
                  coin.denom,
                  coin.amount,
                  CLASSIC_DENOMS.lunc.coinDecimals
                )
          const unitAmount = toUnitAmount(coin.amount, CLASSIC_DENOMS.lunc.coinDecimals)
          const price = value !== undefined && unitAmount > 0 ? value / unitAmount : luncPrice

          return {
            kind: "native",
            denom: coin.denom,
            symbol: chain.displayDenom,
            name: chain.name,
            decimals: CLASSIC_DENOMS.lunc.coinDecimals,
            amount: coin.amount,
            price,
            change: luncChange,
            value,
            chainCount: 1,
            whitelisted: true,
            isBuyable: true,
            iconCandidates: buildWalletIconCandidates({
              denom: coin.denom,
              symbol: chain.displayDenom,
              isClassic,
              fallback: "/system/cw20.svg"
            })
          }
        }

        if (isClassic && coin.denom === CLASSIC_DENOMS.ustc.coinMinimalDenom) {
          const value =
            ustcPrice !== undefined
              ? toUnitAmount(coin.amount, CLASSIC_DENOMS.ustc.coinDecimals) * ustcPrice
              : valueFromSwaprate ??
                resolveDexUsdValue(
                  coin.denom,
                  coin.amount,
                  CLASSIC_DENOMS.ustc.coinDecimals
                )
          const unitAmount = toUnitAmount(coin.amount, CLASSIC_DENOMS.ustc.coinDecimals)
          const price = value !== undefined && unitAmount > 0 ? value / unitAmount : ustcPrice

          return {
            kind: "native",
            denom: coin.denom,
            symbol: "USTC",
            name: "Stablecoin",
            decimals: CLASSIC_DENOMS.ustc.coinDecimals,
            amount: coin.amount,
            price,
            change: ustcChange,
            value,
            chainCount: 1,
            whitelisted: true,
            isBuyable: true,
            iconCandidates: buildWalletIconCandidates({
              denom: coin.denom,
              isClassic,
              fallback: "/system/cw20.svg"
            })
          }
        }

        if (coin.denom.startsWith("ibc/")) {
          const hash = coin.denom.replace("ibc/", "")
          const ibcToken = ibcWhitelist?.[hash]
          const symbol = ibcToken?.symbol ?? "IBC"
          const name = ibcToken?.name ?? symbol
          const decimals = readAssetDecimals(ibcToken?.decimals)
          const unitAmount = walletUnitAmount(coin.amount, decimals)
          const baseDenom = ibcToken?.base_denom ?? coin.denom
          const value =
            calcValueFromSwaprate(coin.amount, coin.denom, decimals, swaprate) ??
            calcFxFallback(coin.amount, decimals, baseDenom) ??
            resolveDexUsdValue(coin.denom, coin.amount, decimals)
          const price = value !== undefined && unitAmount !== undefined && unitAmount > 0 ? value / unitAmount : undefined

          return {
            kind: "ibc",
            denom: coin.denom,
            symbol,
            name,
            decimals,
            amount: coin.amount,
            price,
            change: marketStyleChangeByAsset.get(`native:${coin.denom}`)?.change,
            value,
            chainCount: 1,
            whitelisted: Boolean(ibcToken),
            isBuyable: false,
            provenanceLabel: ibcToken?.provenanceLabel,
            originChainId: ibcToken?.originChainId,
            issuer: ibcToken?.issuer,
            transport: ibcToken?.transport,
            iconCandidates: buildWalletIconCandidates({
              icon: ibcToken?.icon,
              denom: baseDenom,
              isClassic,
              fallback: "/system/ibc.svg"
            })
          }
        }

        const displaySymbol = formatWalletDenom(coin.denom, isClassic)
        const nativeToken = nativeWhitelist[coin.denom.toLowerCase()]
        const identity = resolveNativeAssetIdentity({
          denom: coin.denom,
          candidateSymbol: nativeToken?.symbol ?? displaySymbol,
          candidateName: nativeToken?.name,
          chainKey
        })
        const decimals = readAssetDecimals(nativeToken?.decimals)
        const unitAmount = walletUnitAmount(coin.amount, decimals)
        const value =
          valueFromSwaprate ??
          calcFxFallback(coin.amount, decimals, coin.denom) ??
          resolveDexUsdValue(coin.denom, coin.amount, decimals)
        const price = value !== undefined && unitAmount !== undefined && unitAmount > 0 ? value / unitAmount : undefined

        return {
          kind: "native",
          denom: coin.denom,
          symbol: identity.symbol,
          name: identity.name,
          decimals,
          amount: coin.amount,
          price,
          change: marketStyleChangeByAsset.get(`native:${coin.denom}`)?.change,
          value,
          chainCount: 1,
          whitelisted: Boolean(nativeToken),
          isBuyable: false,
          iconCandidates: buildWalletIconCandidates({
            icon: nativeToken?.icon,
            denom: coin.denom,
            symbol: identity.symbol,
            isClassic,
            fallback: "/system/cw20.svg"
          })
        }
      })

    const hasLunc = nativeRows.some(
      (row) => row.denom === CLASSIC_DENOMS.lunc.coinMinimalDenom
    )
    const hasUstc = isClassic && nativeRows.some(
      (row) => row.denom === CLASSIC_DENOMS.ustc.coinMinimalDenom
    )

    const showNativeDefaults = !isBalanceLoading && !isBalanceError
    if (showNativeDefaults && !hasLunc) {
      const amount = getBalance(CLASSIC_DENOMS.lunc.coinMinimalDenom) ?? "0"
      const unitAmount = toUnitAmount(amount, CLASSIC_DENOMS.lunc.coinDecimals)
      nativeRows.push({
        kind: "native",
        denom: CLASSIC_DENOMS.lunc.coinMinimalDenom,
        symbol: chain.displayDenom,
        name: chain.name,
        decimals: CLASSIC_DENOMS.lunc.coinDecimals,
        amount,
        price: luncPrice,
        change: luncChange,
        value: luncPrice !== undefined ? unitAmount * luncPrice : undefined,
        chainCount: 1,
        whitelisted: true,
        isBuyable: true,
        iconCandidates: buildWalletIconCandidates({
          denom: CLASSIC_DENOMS.lunc.coinMinimalDenom,
          symbol: chain.displayDenom,
          isClassic,
          fallback: "/system/cw20.svg"
        })
      })
    }

    if (showNativeDefaults && isClassic && !hasUstc) {
      const amount = getBalance(CLASSIC_DENOMS.ustc.coinMinimalDenom) ?? "0"
      const unitAmount = toUnitAmount(amount, CLASSIC_DENOMS.ustc.coinDecimals)
      nativeRows.push({
        kind: "native",
        denom: CLASSIC_DENOMS.ustc.coinMinimalDenom,
        symbol: "USTC",
        name: "Stablecoin",
        decimals: CLASSIC_DENOMS.ustc.coinDecimals,
        amount,
        price: ustcPrice,
        change: ustcChange,
        value: ustcPrice !== undefined ? unitAmount * ustcPrice : undefined,
        chainCount: 1,
        whitelisted: true,
        isBuyable: true,
        iconCandidates: buildWalletIconCandidates({
          denom: CLASSIC_DENOMS.ustc.coinMinimalDenom,
          isClassic: true,
          fallback: "/system/cw20.svg"
        })
      })
    }

    const cw20Rows = cw20Balances
      .filter((token) => Number(token.balance) > 0)
      .map((token): WalletAssetRow => {
        const { decimals, value, price } = walletCw20Financials(token, resolveDexUsdValue)

        return {
          kind: "cw20",
          denom: token.address,
          symbol: token.symbol,
          name: token.name ?? token.symbol,
          decimals,
          amount: token.balance,
          balanceReadOnly: Boolean(tokenQueryFailed || isTokenBalanceLoading || token.lastKnown),
          price,
          change: marketStyleChangeByAsset.get(`cw20:${token.address.toLowerCase()}`)?.change,
          value,
          chainCount: 1,
          whitelisted: !token.supplemental,
          isBuyable: false,
          provenanceLabel: token.provenanceLabel,
          originChainId: token.originChainId,
          issuer: token.issuer,
          transport: token.transport,
          iconCandidates: buildCw20IconCandidates(token.icon, token.symbol)
        }
      })

    const nativeRow = nativeRows.find(
      (row) => row.denom === CLASSIC_DENOMS.lunc.coinMinimalDenom
    )
    const ustcRow = isClassic ? nativeRows.find(
      (row) => row.denom === CLASSIC_DENOMS.ustc.coinMinimalDenom
    ) : undefined
    const nativeNonIbc = nativeRows.filter(
      (row) =>
        row.denom !== CLASSIC_DENOMS.lunc.coinMinimalDenom &&
        row.denom !== CLASSIC_DENOMS.ustc.coinMinimalDenom &&
        !row.denom.startsWith("ibc/")
    )
    const ibcRows = nativeRows.filter((row) => row.denom.startsWith("ibc/"))
    const tokenRows = [...cw20Rows, ...ibcRows].sort(sortByValueDesc)

    return [
      nativeRow,
      ustcRow,
      ...nativeNonIbc.sort(sortByValueDesc),
      ...tokenRows
    ].filter(isWalletAssetRow)
  }, [
    balances,
    chain.displayDenom,
    chain.name,
    chainKey,
    cw20Balances,
    fxRates?.MNT,
    fxRates?.TWD,
    getBalance,
    ibcWhitelist,
    isBalanceError,
    isBalanceLoading,
    isClassic,
    luncChange,
    luncPrice,
    marketStyleChangeByAsset,
    nativeWhitelist,
    resolveDexUsdValue,
    swapRateMap,
    isTokenBalanceLoading,
    tokenQueryFailed,
    ustcChange,
    ustcPrice
  ])

  const pageCoinRows = useMemo(
    () =>
      assetRows.filter(
        (asset) => asset.kind === "native" && !asset.denom.startsWith("ibc/")
      ),
    [assetRows]
  )

  const pageTokenRows = useMemo(
    () =>
      assetRows
        .filter((asset) => asset.kind === "cw20" || asset.kind === "ibc")
        .slice()
        .sort(sortByValueDesc),
    [assetRows]
  )

  const tokenCatalog = useMemo<WalletTokenCatalogItem[]>(() => {
    const nativeItems: WalletTokenCatalogItem[] = [
      {
        key: CLASSIC_DENOMS.lunc.coinMinimalDenom,
        symbol: chain.displayDenom,
        name: chain.name,
        iconCandidates: buildWalletIconCandidates({
          denom: CLASSIC_DENOMS.lunc.coinMinimalDenom,
          symbol: chain.displayDenom,
          isClassic,
          fallback: "/system/cw20.svg"
        })
      },
      ...(isClassic
        ? [{
        key: CLASSIC_DENOMS.ustc.coinMinimalDenom,
        symbol: "USTC",
        name: "TerraClassicUSD",
        iconCandidates: buildWalletIconCandidates({
          denom: CLASSIC_DENOMS.ustc.coinMinimalDenom,
          isClassic: true,
          fallback: "/system/cw20.svg"
        })
      }]
        : [])
    ]

    const ibcItems = Object.entries(ibcWhitelist ?? {}).map(([hash, token]) => ({
      key: `ibc/${hash}`,
      symbol: token.symbol,
      name: token.name,
      iconCandidates: buildWalletIconCandidates({
        icon: token.icon,
        denom: token.base_denom,
        isClassic,
        fallback: "/system/ibc.svg"
      })
    }))

    const nativeTokenItems = Object.entries(nativeWhitelist)
      .filter(([denom]) => denom !== CLASSIC_DENOMS.lunc.coinMinimalDenom)
      .map(([denom, token]) => ({
        key: denom,
        symbol: token.symbol,
        name: token.name,
        iconCandidates: buildWalletIconCandidates({
          icon: token.icon,
          denom,
          symbol: token.symbol,
          isClassic,
          fallback: "/system/cw20.svg"
        })
      }))

    const cw20Items = Object.entries(cw20Whitelist ?? {}).map(([address, token]) => ({
      key: address,
      symbol: token.symbol,
      name: token.name ?? token.protocol,
      iconCandidates: buildCw20IconCandidates(token.icon, token.symbol)
    }))

    return [...nativeItems, ...nativeTokenItems, ...ibcItems, ...cw20Items].sort((a, b) =>
      a.symbol.localeCompare(b.symbol)
    )
  }, [chain.displayDenom, chain.name, cw20Whitelist, ibcWhitelist, isClassic, nativeWhitelist])

  const netWorth = useMemo(
    () => tokenBalancesIncomplete
      ? undefined
      : assetRows.reduce((sum, asset) => sum + (asset.value ?? 0), 0),
    [assetRows, tokenBalancesIncomplete]
  )

  return {
    assetRows,
    balances,
    getBalance,
    hasBalanceSnapshot,
    isBalanceError,
    isBalanceLoading,
    isTokenBalanceError,
    isTokenBalanceLoading,
    retryCw20Whitelist: cw20WhitelistQuery.isError ? cw20WhitelistQuery.refetch : undefined,
    luncPrice,
    netWorth,
    pageCoinRows,
    pageTokenRows,
    tokenCatalog
  }
}

export { buildWalletIconCandidates, formatWalletDenom }
