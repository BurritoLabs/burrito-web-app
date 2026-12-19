import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query"
import { useMarketDirectory } from "./useMarketDirectory"
import PageShell from "../PageShell"
import { MarketAssetIcon as AssetIcon } from "./MarketPairAssetIcon"
import styles from "../Market.module.css"
import {
  fetchMarketPoolLive,
  fetchMarketPools,
  type MarketPoolSnapshot
} from "../../app/data/market"
import {
  useResolvedNativeWhitelist,
  useResolvedIbcWhitelist,
  useResolvedCw20Whitelist
} from "../../app/data/terraAssets"
import { useCw20Supplies } from "../../app/data/cw20"
import { fetchPrices } from "../../app/data/classic"
import {
  fetchCirculatingSnapshot,
  fetchCurrentPhoenixDashboardSnapshot
} from "../../app/data/dashboard"
import { fetchNativeSupplies } from "../../app/data/nativeSupplies"
import { formatNumber, formatPercent, formatUsd, toUnitAmount } from "../../app/utils/format"
import {
  buildClassicNativeIconCandidates,
  buildCw20IconCandidates,
  buildIbcAssetIconCandidates
} from "../../app/utils/assetIcons"
import {
  normalizeAssetKey,
  resolveNativeAssetIdentity
} from "../../app/utils/assetIdentity"
import { splitDexLabel } from "../../app/utils/dexDisplay"
import { getAssetProvenanceLabel } from "../../app/utils/assetProvenance"
import {
  formatUsdCompact,
  numberToPlainString,
  trimFractionByNonZeroDigits
} from "../../app/utils/numberDisplay"
import { calculatePoolLiquidityUsd } from "../../app/market/liquidity"
import { formatVolumeWithUnit, indexedPoolVolume, poolVolumeUsd } from "../../app/market/pairChart"
import { deriveUsdPriceGraphFromPools } from "../../app/market/priceGraph"
import { guardChainRelativeValuation } from "../../app/market/valuationGuard"
import { calculatePairPriceChange } from "../../app/market/priceChange"
import { selectCw20MarketSupplyContracts } from "../../app/market/marketSupplySelection"
import { hydrateMarketCw20Presentation } from "../../app/market/assetPresentation"
import { resolveCw20ReservePrice, resolveCw20ReserveValuation } from "../../app/market/cw20Pricing"
import { resolveNativeMarketDecimals } from "../../app/data/assetPrecision"
import {
  resolveBondingSpotPrice,
  supportsReserveRatioPricing
} from "../../app/market/poolPricing"
import {
  getMarketDexFilterOptions,
  type MarketDexFilter
} from "../../app/market/dexFilters"
import { useAppChain } from "../../app/appChainContext"

type SortMetric = "change" | "volume" | "liquidity" | "marketCap"
type SortDirection = "desc" | "asc"
type Timeframe = "1h" | "24h" | "7d"
type ResolvedAsset = {
  id: string
  key: string
  symbol: string
  name: string
  decimals: number
  iconCandidates: string[]
  isLunc: boolean
  isUstc: boolean
  provenanceLabel?: string
  originChainId?: string
  issuer?: string
  transport?: string
}

type MarketCard = {
  bonding?: MarketPoolSnapshot["bonding"]
  id: string
  pairAddress: string
  pairLabel: string
  poolType: string
  dexLabel: string
  dexId: string
  left: ResolvedAsset
  right: ResolvedAsset
  leftAmount: number
  rightAmount: number
  priceBase: ResolvedAsset
  priceQuote: ResolvedAsset
  priceValue?: number
  priceLabel?: string
  priceUsd?: number
  priceUsesReserveUnits: boolean
  marketCapUsd?: number
  liquidityUsd?: number
  priceConfidenceUsd?: number
  volumes?: Partial<Record<Timeframe, Record<string, number>>>
  observedVolume?: MarketPoolSnapshot["observedVolume"]
}

const PAGE_SIZE = 16
const EMPTY_POOLS: MarketPoolSnapshot[] = []
const combinePoolReads = (results: UseQueryResult<MarketPoolSnapshot | null>[]) => ({
  rows: results.flatMap(row => row.data ? [row.data] : []),
  loading: results.some(row => row.isLoading)
})
const LIVE_POOL_REFRESH_LIMIT = 12
const SORT_METRIC_OPTIONS: Array<{ value: SortMetric; label: string }> = [
  { value: "change", label: "% Change" },
  { value: "volume", label: "Volume" },
  { value: "liquidity", label: "Liquidity" },
  { value: "marketCap", label: "Market Cap" }
]
const buildNativeIconCandidates = (
  denom: string,
  symbol: string,
  primaryIcon?: string
) => buildClassicNativeIconCandidates({ denom, symbol, primaryIcon })

const buildIbcIconCandidates = ({
  ibcIcon,
  hexxagonIcon,
  symbol,
  baseDenom
}: {
  ibcIcon?: string
  hexxagonIcon?: string
  symbol?: string
  baseDenom?: string
}) =>
  buildIbcAssetIconCandidates([hexxagonIcon, ibcIcon], "/system/ibc.svg", {
    symbol,
    baseDenom
  })

const shouldSwapForDisplay = (left: ResolvedAsset, right: ResolvedAsset) => {
  const leftIsCw20 = left.id.startsWith("cw20:")
  const rightIsCw20 = right.id.startsWith("cw20:")

  // CW20 always stays in front when paired with non-CW20.
  if (leftIsCw20 !== rightIsCw20) {
    return !leftIsCw20 && rightIsCw20
  }

  // Native LUNC/USTC pair should always be LUNC first, USTC second.
  if (left.isUstc && right.isLunc) return true

  return false
}

const getDexFilterBucket = (
  card: Pick<MarketCard, "dexId" | "dexLabel">
): MarketDexFilter => {
  const value = `${card.dexId} ${card.dexLabel}`.toLowerCase()
  if (value.includes("terraport")) return "terraport"
  if (value.includes("terraswap")) return "terraswap"
  if (value.includes("astroport")) return "astroport"
  if (value.includes("phoenix")) return "phoenix"
  if (value.includes("garuda")) return "garuda"
  if (value.includes("white whale") || value.includes("white-whale")) {
    return "white-whale"
  }
  if (value.includes("luncswap")) return "luncswap"
  if (value.includes("terra.pump") || value.includes("terra-pump")) {
    return "terra-pump"
  }
  if (value.includes("luncpump")) return "luncpump"
  if (value.includes("weso defi") || value.includes("weso-defi")) return "weso-defi"
  return "all"
}

const formatUsdSmart = (value?: number) => {
  if (value === undefined || value === null || Number.isNaN(value)) return "--"
  const abs = Math.abs(value)
  const sign = value < 0 ? "-" : ""
  const plain = numberToPlainString(abs)
  const [intPartRaw, fractionRaw = ""] = plain.split(".")
  const intPart = intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  const keptFraction = trimFractionByNonZeroDigits(fractionRaw, 4, 24)

  if (!keptFraction) return `${sign}$${intPart}`

  const leadingZeros = keptFraction.match(/^0+/)?.[0].length ?? 0
  const significant = keptFraction.slice(leadingZeros)
  if (intPartRaw === "0" && leadingZeros >= 3 && significant) {
    return (
      <>
        {sign}$0.0
        <span className={styles.priceZeroCount}>{leadingZeros}</span>
        {significant}
      </>
    )
  }

  return `${sign}$${intPart}.${keptFraction}`
}

const Market = () => {
  const location = useLocation()
  const { chain, chainKey } = useAppChain()
  const [search, setSearch] = useState("")
  const [sortMetric, setSortMetric] = useState<SortMetric>("liquidity")
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc")
  const [dexFilter, setDexFilter] = useState<MarketDexFilter>("all")
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const [dexMenuOpen, setDexMenuOpen] = useState(false)
  const [timeframe, setTimeframe] = useState<Timeframe>("24h")
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const dexMenuRef = useRef<HTMLDivElement | null>(null)
  const sortMenuRef = useRef<HTMLDivElement | null>(null)
  const dexFilterOptions = useMemo(
    () => getMarketDexFilterOptions(chainKey),
    [chainKey]
  )
  const mainDexFilterOptions = useMemo(
    () => dexFilterOptions.slice(0, 5),
    [dexFilterOptions]
  )
  const secondaryDexFilterOptions = useMemo(
    () => dexFilterOptions.slice(5),
    [dexFilterOptions]
  )
  const effectiveDexFilter = dexFilterOptions.some(
    (option) => option.value === dexFilter
  )
    ? dexFilter
    : "all"

  const { catalog, snapshot: packagedSnapshot, pairs } = useMarketDirectory()
  const { data: classicPools, dataUpdatedAt: poolsUpdatedAt, isLoading: isPoolsLoading, isPlaceholderData } = useQuery({
    queryKey: ["market", chain.chainId, "pools", pairs.map(pair => pair.pair).join(",")],
    queryFn: () => fetchMarketPools(pairs),
    placeholderData: packagedSnapshot?.pools,
    enabled: chainKey === "lunc" && pairs.length > 0 && !catalog.isPlaceholderData,
    staleTime: 30_000,
    refetchInterval: 60_000
  })

  const { data: cw20Whitelist = {} } = useResolvedCw20Whitelist()
  // The Phoenix catalogue has no bulk reserve endpoint. Filter the directory
  // first and load just one window, sharing each pool read with its detail page.
  const phoenixPairs = useMemo(() => {
    if (chainKey !== "luna") return []
    const keyword = search.trim().toLowerCase()
    return pairs.filter(pair => {
      if (effectiveDexFilter !== "all" && getDexFilterBucket(pair) !== effectiveDexFilter) return false
      if (!keyword) return true
      const tokens = pair.assets.flatMap(key => {
        const token = cw20Whitelist[key]
        return [key, key === "uluna" ? "LUNA" : "", token?.symbol, token?.name]
      })
      return [pair.dexLabel, pair.pair, ...tokens].join(" ").toLowerCase().includes(keyword)
    })
  }, [chainKey, cw20Whitelist, effectiveDexFilter, pairs, search])
  const windowSize = chainKey === "luna" ? visibleCount : 0
  const live = useQueries({
    queries: phoenixPairs.slice(0, windowSize).map(pair => ({
      queryKey: ["market", chain.chainId, "pool-live", pair.dexId, pair.pair],
      queryFn: () => fetchMarketPoolLive(pair),
      staleTime: 45_000,
      refetchInterval: 90_000,
      retry: false
    })),
    combine: combinePoolReads
  })
  const pools = chainKey === "luna" ? live.rows : classicPools ?? packagedSnapshot?.pools ?? EMPTY_POOLS
  const hasMorePools = phoenixPairs.length > windowSize

  // Start with registry labels. Delay on-chain metadata until the sorted
  // viewport settles; a 4,000-pool index is not a batch of user selections.
  const [requested, setRequested] = useState<{ chain: string; denoms: string[] }>()
  const denoms = requested?.chain === chain.chainId ? requested.denoms : undefined
  const { data: nativeWhitelist = {} } = useResolvedNativeWhitelist(denoms)
  const { data: ibcWhitelist = {} } = useResolvedIbcWhitelist(denoms)

  const { data: prices } = useQuery({
    queryKey: ["prices", chain.chainId],
    queryFn: fetchPrices,
    staleTime: 2 * 60 * 1000,
    refetchInterval: ({ state }) => state.error || state.data?._meta?.stale ? 60_000 : 5 * 60_000
  })
  const nativePrice = chainKey === "luna" ? prices?.luna : prices?.lunc

  const { data: dashboardSnapshot } = useQuery({
    queryKey: ["dashboard", chain.chainId, "circulating", "market"],
    queryFn: () =>
      chainKey === "luna"
        ? fetchCurrentPhoenixDashboardSnapshot()
        : fetchCirculatingSnapshot(),
    staleTime: 10 * 60 * 1000,
    refetchInterval: 15 * 60 * 1000
  })

  const resolveAsset = useCallback(
    (assetId: string): ResolvedAsset => {
      if (assetId.startsWith("native:")) {
        const denom = assetId.slice(7)
        const isIbc = denom.startsWith("ibc/")
        if (isIbc) {
          const hash = denom.slice(4).toUpperCase()
          const ibc = ibcWhitelist[hash]
          const ibcHexxagon = cw20Whitelist[`ibc/${hash.toLowerCase()}`]
          const symbol = ibc?.symbol || ibcHexxagon?.symbol || "IBC"
          const name = ibc?.name || ibcHexxagon?.name || symbol
          return {
            id: assetId,
            key: normalizeAssetKey(denom),
            symbol,
            name,
            decimals: ibc?.decimals ?? ibcHexxagon?.decimals ?? 6,
            iconCandidates: buildIbcIconCandidates({
              ibcIcon: ibc?.icon,
              hexxagonIcon: ibcHexxagon?.icon,
              symbol,
              baseDenom: ibc?.base_denom
            }),
            isLunc: false,
            isUstc: false,
            provenanceLabel: ibc?.provenanceLabel,
            originChainId: ibc?.originChainId,
            issuer: ibc?.issuer,
            transport: ibc?.transport
          }
        }
        const nativeToken = nativeWhitelist[denom.toLowerCase()]
        const identity = resolveNativeAssetIdentity({
          denom,
          candidateSymbol: nativeToken?.symbol,
          candidateName: nativeToken?.name,
          chainKey
        })
        return {
          id: assetId,
          key: normalizeAssetKey(denom),
          symbol: identity.symbol,
          name: identity.name,
          decimals: nativeToken?.decimals ?? 6,
          iconCandidates: buildNativeIconCandidates(
            denom,
            identity.symbol,
            nativeToken?.icon
          ),
          isLunc: denom === "uluna",
          isUstc: denom === "uusd"
        }
      }

      const contract = assetId.startsWith("cw20:") ? assetId.slice(5).toLowerCase() : ""
      const token = cw20Whitelist[contract]
      const symbol = token?.symbol || `${contract.slice(0, 6)}...${contract.slice(-4)}`
      return {
        id: assetId,
        key: normalizeAssetKey(contract),
        symbol,
        name: token?.name || symbol,
        decimals: token?.decimals ?? 6,
        iconCandidates: buildCw20IconCandidates(token?.icon, token?.symbol),
        isLunc: false,
        isUstc: false,
        provenanceLabel: token?.provenanceLabel,
        originChainId: token?.originChainId,
        issuer: token?.issuer,
        transport: token?.transport
      }
    },
    [chainKey, cw20Whitelist, ibcWhitelist, nativeWhitelist]
  )

  const poolGraphUsdPrices = useMemo(
    () =>
      deriveUsdPriceGraphFromPools({
        pools,
        seedAssetIds: ["native:uluna", "native:uusd"],
        getDecimals: (assetId) => resolveAsset(assetId).decimals,
        getSeedUsdPrice: (_assetId, normalizedKey) => {
          if (normalizedKey === "uluna") return nativePrice?.usd
          if (normalizedKey === "uusd") return prices?.ustc?.usd
          return undefined
        }
      }),
    [nativePrice?.usd, pools, prices?.ustc?.usd, resolveAsset]
  )

  const getAssetUsdPrice = useCallback(
    (asset: ResolvedAsset) => {
      if (asset.isLunc) return nativePrice?.usd
      if (asset.isUstc) return prices?.ustc?.usd
      if (asset.id.startsWith("native:") && resolveNativeMarketDecimals(asset.id.slice(7), nativeWhitelist, ibcWhitelist) === undefined) return undefined
      // The list already has the pool reserves. Do not fetch every pool again
      // for an estimate; missing prices stay unknown until data is available.
      return poolGraphUsdPrices[asset.key]?.price
    },
    [ibcWhitelist, nativeWhitelist, nativePrice?.usd, poolGraphUsdPrices, prices?.ustc?.usd]
  )

  const getAssetPriceConfidence = useCallback(
    (asset: ResolvedAsset) => {
      if (asset.isLunc || asset.isUstc) return Number.POSITIVE_INFINITY
      return poolGraphUsdPrices[asset.key]?.liquidity
    },
    [poolGraphUsdPrices]
  )

  const chainMarketCapUsd =
    nativePrice?.usd_market_cap ??
    (nativePrice?.usd !== undefined && dashboardSnapshot?.circulatingLunc
      ? nativePrice.usd * dashboardSnapshot.circulatingLunc
      : undefined)

  const getAssetChange = useCallback(
    (asset: ResolvedAsset, tf: Timeframe) => {
      if (asset.isLunc) {
        if (tf === "1h") return nativePrice?.usd_1h_change
        if (tf === "7d") return nativePrice?.usd_7d_change
        return nativePrice?.usd_24h_change
      }
      if (asset.isUstc) {
        if (tf === "1h") return prices?.ustc?.usd_1h_change
        if (tf === "7d") return prices?.ustc?.usd_7d_change
        return prices?.ustc?.usd_24h_change
      }
      return undefined
    },
    [nativePrice, prices]
  )

  const buildMarketCard = useCallback(
    (pool: MarketPoolSnapshot): MarketCard | null => {
      let left = resolveAsset(pool.poolAssets[0].id)
      let right = resolveAsset(pool.poolAssets[1].id)
      let leftAmount = toUnitAmount(pool.poolAssets[0].amount, left.decimals)
      let rightAmount = toUnitAmount(pool.poolAssets[1].amount, right.decimals)

      if (shouldSwapForDisplay(left, right)) {
        ;[left, right] = [right, left]
        ;[leftAmount, rightAmount] = [rightAmount, leftAmount]
      }

      if (leftAmount <= 0 || rightAmount <= 0) return null

      // Price display rule: always use the displayed left/right order.
      const priceBase = left
      const priceQuote = right
      const usesReserveRatioPricing = supportsReserveRatioPricing(pool.type)
      const priceValue =
        resolveBondingSpotPrice({
          priceBaseId: priceBase.id,
          priceQuoteId: priceQuote.id,
          spotPriceAmount: pool.bonding?.spotPriceAmount,
          spotPriceAssetId: pool.bonding?.spotPriceAssetId
        }) ??
        (usesReserveRatioPricing ? rightAmount / leftAmount : undefined)

      const leftUsd = getAssetUsdPrice(left)
      const rightUsd = getAssetUsdPrice(right)
      const bondingLiquidityUsd =
        pool.bonding?.liquidityAssetId && pool.bonding?.liquidityAmount
          ? (() => {
              const liquidityAsset = resolveAsset(pool.bonding!.liquidityAssetId!)
              const liquidityAssetUsd = getAssetUsdPrice(liquidityAsset)
              if (liquidityAssetUsd === undefined) return undefined
              const liquidityAmount = toUnitAmount(
                pool.bonding!.liquidityAmount!,
                liquidityAsset.decimals
              )
              return Number.isFinite(liquidityAmount)
                ? liquidityAmount * liquidityAssetUsd
                : undefined
            })()
          : undefined
      const leftValue = leftUsd !== undefined ? leftUsd * leftAmount : undefined
      const rightValue = rightUsd !== undefined ? rightUsd * rightAmount : undefined
      const calculatedLiquidityUsd = calculatePoolLiquidityUsd({
        bondingLiquidityUsd,
        leftValue,
        pool,
        rightValue
      })
      const finiteConfidence = [
        getAssetPriceConfidence(left),
        getAssetPriceConfidence(right)
      ].filter((value): value is number => value !== undefined && Number.isFinite(value))
      const priceConfidenceUsd = finiteConfidence.length
        ? Math.min(...finiteConfidence)
        : undefined
      const confidenceLimitedLiquidityUsd =
        usesReserveRatioPricing &&
        calculatedLiquidityUsd !== undefined &&
        priceConfidenceUsd !== undefined
          ? Math.min(calculatedLiquidityUsd, priceConfidenceUsd)
          : calculatedLiquidityUsd
      const liquidityUsd = guardChainRelativeValuation(
        confidenceLimitedLiquidityUsd,
        chainMarketCapUsd
      )

      const priceQuoteUsd = getAssetUsdPrice(priceQuote)
      const priceUsd =
        leftUsd ??
        (priceValue !== undefined && priceQuoteUsd !== undefined
          ? priceValue * priceQuoteUsd
          : undefined)
      const marketCapUsd =
        priceBase.isLunc
          ? (nativePrice?.usd_market_cap ??
            (priceUsd !== undefined && dashboardSnapshot?.circulatingLunc
              ? priceUsd * dashboardSnapshot.circulatingLunc
              : undefined))
          : priceBase.isUstc
            ? (prices?.ustc?.usd_market_cap ??
              (priceUsd !== undefined && dashboardSnapshot?.circulatingUstc
                ? priceUsd * dashboardSnapshot.circulatingUstc
                : undefined))
            : undefined

      return {
        bonding: pool.bonding,
        id: `${pool.dexId}:${pool.pair}`,
        pairAddress: pool.pair,
        pairLabel: `${left.symbol}/${right.symbol}`,
        poolType: pool.type,
        dexId: pool.dexId,
        dexLabel: pool.dexLabel,
        volumes: pool.volumes,
        observedVolume: pool.observedVolume,
        left,
        right,
        leftAmount,
        rightAmount,
        priceBase,
        priceQuote,
        priceValue,
        priceLabel:
          priceValue !== undefined
            ? `1 ${priceBase.symbol} ≈ ${formatNumber(priceValue, priceValue < 1 ? 6 : 4)} ${priceQuote.symbol}`
            : undefined,
        priceUsd,
        priceUsesReserveUnits: leftUsd !== undefined && !priceBase.isLunc && !priceBase.isUstc,
        marketCapUsd,
        liquidityUsd,
        priceConfidenceUsd
      }
    },
    [
      dashboardSnapshot,
      chainMarketCapUsd,
      getAssetPriceConfidence,
      getAssetUsdPrice,
      nativePrice?.usd_market_cap,
      prices?.ustc?.usd_market_cap,
      resolveAsset
    ]
  )

  const cards = useMemo<MarketCard[]>(
    () => pools.map((pool) => buildMarketCard(pool)).filter((card): card is MarketCard => Boolean(card)),
    [buildMarketCard, pools]
  )

  const dexFilterCounts = useMemo(() => {
    const counts = dexFilterOptions.reduce(
      (acc, option) => ({ ...acc, [option.value]: 0 }),
      {} as Record<MarketDexFilter, number>
    )

    cards.forEach((card) => {
      counts.all += 1
      const bucket = getDexFilterBucket(card)
      if (bucket !== "all" && bucket in counts) counts[bucket] += 1
    })

    return counts
  }, [cards, dexFilterOptions])

  const getPairChange = useCallback(
    (card: MarketCard, tf: Timeframe) => {
      const baseChange = getAssetChange(card.priceBase, tf)
      const quoteChange = getAssetChange(card.priceQuote, tf)
      return calculatePairPriceChange(baseChange, quoteChange)
    },
    [getAssetChange]
  )

  // Price each indexed amount once, not for every comparison in both lists.
  // Missing USD rates never put unrelated token quantities on the same scale.
  const [volumeTick, setVolumeTick] = useState(0)
  useEffect(() => {
    if (sortMetric !== "volume") return
    const timer = window.setInterval(() => setVolumeTick(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [sortMetric])
  const volumeMetrics = useMemo(() => {
    const results = new Map<string, { usd?: number; indexedLabel?: string }>()
    if (sortMetric !== "volume") return results
    const now = Math.max(volumeTick, poolsUpdatedAt)
    for (const card of cards) {
      const { priceBase: base, priceQuote: quote } = card
      const indexed = indexedPoolVolume(card.observedVolume, timeframe, base.key, quote.key, now)
      if (indexed) {
        const asset = indexed.unit === "base" ? base : quote
        const usd = getAssetUsdPrice(asset)
        const value = usd !== undefined && usd > 0 && Number.isFinite(indexed.value * usd)
          ? indexed.value * usd : undefined
        results.set(card.id, { usd: value, indexedLabel: value === undefined
          ? formatVolumeWithUnit(indexed.value, asset.symbol) : formatUsdCompact(value) })
      } else if (card.volumes?.[timeframe]) {
        results.set(card.id, { usd: poolVolumeUsd(card.volumes[timeframe], base.key, quote.key,
          getAssetUsdPrice(base), getAssetUsdPrice(quote)) })
      }
    }
    return results
  }, [cards, getAssetUsdPrice, sortMetric, timeframe, volumeTick, poolsUpdatedAt])

  const filteredCards = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return cards.filter((card) => {
      if (
        effectiveDexFilter !== "all" &&
        getDexFilterBucket(card) !== effectiveDexFilter
      ) {
        return false
      }
      if (!keyword) return true
      const haystack = [
        card.pairLabel,
        card.dexLabel,
        card.left.symbol,
        card.right.symbol,
        card.left.name,
        card.right.name,
        card.pairAddress,
        card.left.id,
        card.right.id
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(keyword)
    })
  }, [cards, effectiveDexFilter, search])

  const supplyCards = useMemo(() => {
    if (sortMetric === "marketCap") return filteredCards

    const sorted = [...filteredCards]
    sorted.sort((a, b) => {
      const resolveMetricValue = (card: MarketCard) => {
        if (sortMetric === "change") return getPairChange(card, timeframe)
        if (sortMetric === "volume") return volumeMetrics.get(card.id)?.usd
        return card.liquidityUsd
      }

      const valueA = resolveMetricValue(a)
      const valueB = resolveMetricValue(b)
      if (valueA === undefined && valueB === undefined) return 0
      if (valueA === undefined) return 1
      if (valueB === undefined) return -1
      return sortDirection === "asc" ? valueA - valueB : valueB - valueA
    })

    return sorted.slice(0, visibleCount)
  }, [
    filteredCards,
    volumeMetrics,
    getPairChange,
    sortDirection,
    sortMetric,
    timeframe,
    visibleCount
  ])

  const cw20SupplyContracts = useMemo(
    () => selectCw20MarketSupplyContracts(supplyCards),
    [supplyCards]
  )

  const { data: cw20Supplies = {} } = useCw20Supplies(
    cw20SupplyContracts,
    cw20Whitelist
  )

  const nativeSupplyDenoms = useMemo(
    () =>
      Array.from(
        new Set(
          supplyCards
            .map((card) => card.priceBase)
            .filter(
              (asset) =>
                asset.id.startsWith("native:") && !asset.isLunc && !asset.isUstc &&
                resolveNativeMarketDecimals(asset.id.slice(7), nativeWhitelist, ibcWhitelist) !== undefined
            )
            .map((asset) => ({ denom: asset.id.slice(7), decimals: asset.decimals }))
            .map((entry) => `${entry.denom}:${entry.decimals}`)
        )
      ).map((entry) => {
        const [denom, decimals] = entry.split(":")
        return { denom, decimals: Number(decimals || "6") }
      }),
    [ibcWhitelist, nativeWhitelist, supplyCards]
  )

  const { data: nativeSupplies = {} } = useQuery({
    queryKey: [
      "native-supplies",
      chain.chainId,
      chain.runtime.chain.lcd,
      nativeSupplyDenoms.map((entry) => `${entry.denom}:${entry.decimals}`).join("|")
    ],
    queryFn: () => fetchNativeSupplies(nativeSupplyDenoms, chain.runtime.chain),
    enabled: nativeSupplyDenoms.length > 0,
    staleTime: 10 * 60 * 1000,
    refetchInterval: 20 * 60 * 1000
  })

  const getCardMarketCapUsd = useCallback(
    (card: MarketCard) => {
      // Market cap should always match the displayed base asset (left side / priceBase).
      // Do not override CW20 pairs just because quote side is LUNC/USTC.
      if (card.priceBase.isLunc) {
        return (
          nativePrice?.usd_market_cap ??
          (nativePrice?.usd !== undefined && dashboardSnapshot?.circulatingLunc
            ? nativePrice.usd * dashboardSnapshot.circulatingLunc
            : undefined)
        )
      }
      if (card.priceBase.isUstc) {
        return (
          prices?.ustc?.usd_market_cap ??
          (prices?.ustc?.usd !== undefined && dashboardSnapshot?.circulatingUstc
            ? prices.ustc.usd * dashboardSnapshot.circulatingUstc
            : undefined)
        )
      }

      if (card.marketCapUsd !== undefined) return card.marketCapUsd
      if ((card.priceConfidenceUsd ?? 0) < 1_000) return undefined
      if (card.priceBase.id.startsWith("native:") && card.priceUsd !== undefined) {
        const denom = card.priceBase.id.slice(7)
        if (resolveNativeMarketDecimals(denom, nativeWhitelist, ibcWhitelist) === undefined) return undefined
        if (nativeSupplies[denom]?.decimals !== card.priceBase.decimals) return undefined
        const units = nativeSupplies[denom]?.units
        if (units !== undefined) {
          return guardChainRelativeValuation(units * card.priceUsd, chainMarketCapUsd)
        }
      }
      if (!card.priceBase.id.startsWith("cw20:")) return undefined
      if (card.priceUsd === undefined) return undefined
      const contract = card.priceBase.id.slice(5).toLowerCase()
      if (!card.priceUsesReserveUnits) return undefined
      const value = resolveCw20ReserveValuation(
        card.priceUsd, card.priceBase.decimals, cw20Supplies[contract]
      )
      return guardChainRelativeValuation(value, chainMarketCapUsd)
    },
    [chainMarketCapUsd, cw20Supplies, dashboardSnapshot, ibcWhitelist, nativeWhitelist, nativePrice, nativeSupplies, prices]
  )

  const compareMarketCards = useCallback(
    (a: MarketCard, b: MarketCard) => {
      const resolveMetricValue = (card: MarketCard) => {
        if (sortMetric === "change") return getPairChange(card, timeframe)
        if (sortMetric === "volume") return volumeMetrics.get(card.id)?.usd
        if (sortMetric === "marketCap") return getCardMarketCapUsd(card)
        return card.liquidityUsd
      }

      const valueA = resolveMetricValue(a)
      const valueB = resolveMetricValue(b)

      if (valueA === undefined && valueB === undefined) return 0
      if (valueA === undefined) return 1
      if (valueB === undefined) return -1

      return sortDirection === "asc" ? valueA - valueB : valueB - valueA
    },
    [
      getCardMarketCapUsd,
      volumeMetrics,
      getPairChange,
      sortDirection,
      sortMetric,
      timeframe
    ]
  )

  const filteredAndSorted = useMemo(
    () => [...filteredCards].sort(compareMarketCards),
    [compareMarketCards, filteredCards]
  )

  const visible = useMemo(
    () => filteredAndSorted.slice(0, visibleCount),
    [filteredAndSorted, visibleCount]
  )
  const hasMore = filteredAndSorted.length > visible.length
  const visibleDenoms = useMemo(() => Array.from(new Set(visible.flatMap(card =>
    [card.left.id, card.right.id].filter(id => id.startsWith("native:") &&
      id !== "native:uluna" && id !== "native:uusd").map(id => id.slice(7))
  ))).sort().join(","), [visible])
  useEffect(() => {
    if (!visibleDenoms) return
    const timer = window.setTimeout(() => {
      setRequested(current => {
        const previous = current?.chain === chain.chainId ? current.denoms : []
        const next = new Set([...previous, ...visibleDenoms.split(",")])
        return next.size === previous.length ? current :
          { chain: chain.chainId, denoms: Array.from(next) }
      })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [chain.chainId, visibleDenoms])
  const visibleCw20Contracts = useMemo(
    () =>
      Array.from(
        new Set(
          visible.flatMap((card) =>
            [card.left.id, card.right.id, card.priceBase.id, card.priceQuote.id]
              .filter((id) => id.startsWith("cw20:"))
              .map((id) => id.slice(5).toLowerCase())
          )
        )
      ).sort(),
    [visible]
  )
  const { data: visibleCw20Whitelist = {} } =
    useResolvedCw20Whitelist(visibleCw20Contracts, { skipMarketing: true })
  // Reuse strict token_info/supply reads for displayed prices, including pools
  // below the market-cap confidence threshold. Do not verify the whole graph.
  const { data: visibleCw20Supplies = {} } = useCw20Supplies(visibleCw20Contracts)
  const getCardDisplayPriceUsd = (card: MarketCard) => {
    if (card.priceBase.id.startsWith("native:") && resolveNativeMarketDecimals(card.priceBase.id.slice(7), nativeWhitelist, ibcWhitelist) === undefined) return undefined
    if (!card.priceBase.id.startsWith("cw20:")) return card.priceUsd
    if (!card.priceUsesReserveUnits) return undefined
    const contract = card.priceBase.id.slice(5).toLowerCase()
    return resolveCw20ReservePrice(
      card.priceUsd, card.priceBase.decimals,
      visibleCw20Supplies[contract] ?? cw20Supplies[contract]
    )
  }
  const liveRefreshCards = visible.slice(0, LIVE_POOL_REFRESH_LIMIT)
  const liveRefreshKey = liveRefreshCards
    .map((card) => `${card.dexId}:${card.pairAddress}`)
    .join("|")

  const { data: liveVisiblePools = [] } = useQuery({
    queryKey: [
      "market",
      chain.chainId,
      "visible-pools-live",
      liveRefreshKey
    ],
    queryFn: async () => {
      const rows = await Promise.all(
        liveRefreshCards.map((card) =>
          fetchMarketPoolLive({
            pair: card.pairAddress,
            dexId: card.dexId,
            dexLabel: card.dexLabel,
            type: card.poolType,
            assets: [card.left.key, card.right.key]
          })
        )
      )
      return rows.filter((row): row is MarketPoolSnapshot => Boolean(row))
    },
    enabled: chainKey === "lunc" && liveRefreshCards.length > 0,
    initialData: [],
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000
  })

  const liveCardById = useMemo(() => {
    const map = new Map<string, MarketCard>()
    const baseCardById = new Map(visible.map((card) => [card.id, card]))
    liveVisiblePools.forEach((pool) => {
      const card = buildMarketCard(pool)
      if (!card) return
      const baseCard = baseCardById.get(card.id)
      map.set(
        card.id,
        baseCard ? { ...card, volumes: card.volumes ?? baseCard.volumes,
          observedVolume: card.observedVolume ?? baseCard.observedVolume } : card
      )
    })
    return map
  }, [buildMarketCard, liveVisiblePools, visible])

  const hydrateVisibleCw20Asset = useCallback(
    (asset: ResolvedAsset) => hydrateMarketCw20Presentation(asset, visibleCw20Whitelist),
    [visibleCw20Whitelist]
  )

  const hydrateVisibleCard = useCallback(
    (card: MarketCard): MarketCard => {
      const left = hydrateVisibleCw20Asset(card.left)
      const right = hydrateVisibleCw20Asset(card.right)
      const priceBase =
        card.priceBase.id === card.left.id
          ? left
          : card.priceBase.id === card.right.id
            ? right
            : hydrateVisibleCw20Asset(card.priceBase)
      const priceQuote =
        card.priceQuote.id === card.left.id
          ? left
          : card.priceQuote.id === card.right.id
            ? right
            : hydrateVisibleCw20Asset(card.priceQuote)

      return {
        ...card,
        left,
        right,
        priceBase,
        priceQuote,
        pairLabel: `${left.symbol}/${right.symbol}`,
        priceLabel:
          card.priceValue !== undefined
            ? `1 ${priceBase.symbol} ≈ ${formatNumber(card.priceValue, card.priceValue < 1 ? 6 : 4)} ${priceQuote.symbol}`
            : card.priceLabel
      }
    },
    [hydrateVisibleCw20Asset]
  )

  const displayVisible = useMemo(() => {
    const hydrated = visible.map((card) =>
      hydrateVisibleCard(liveCardById.get(card.id) ?? card)
    )
    const refreshedHead = hydrated
      .slice(0, LIVE_POOL_REFRESH_LIMIT)
      .sort(compareMarketCards)

    return [...refreshedHead, ...hydrated.slice(LIVE_POOL_REFRESH_LIMIT)]
  }, [
    compareMarketCards,
    hydrateVisibleCard,
    liveCardById,
    visible
  ])
  const isLoading = pools.length === 0 && (catalog.isLoading || isPoolsLoading || live.loading)
  const selectedSortMetric =
    SORT_METRIC_OPTIONS.find((option) => option.value === sortMetric) ?? SORT_METRIC_OPTIONS[0]
  const selectedDexFilter =
    dexFilterOptions.find((option) => option.value === effectiveDexFilter) ??
    dexFilterOptions[0]
  const selectedSecondaryDexFilter = secondaryDexFilterOptions.find(
    (option) => option.value === effectiveDexFilter
  )
  const secondaryDexCount = secondaryDexFilterOptions.reduce(
    (total, option) => total + (dexFilterCounts[option.value] ?? 0),
    0
  )

  useEffect(() => {
    if (!sortMenuOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!sortMenuRef.current?.contains(event.target as Node)) {
        setSortMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSortMenuOpen(false)
      }
    }

    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [sortMenuOpen])

  useEffect(() => {
    if (!dexMenuOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!dexMenuRef.current?.contains(event.target as Node)) {
        setDexMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDexMenuOpen(false)
      }
    }

    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [dexMenuOpen])


  return (
    <PageShell title="Market">
      <div className={styles.marketShell}>
        <section className={`card ${styles.toolbar}`}>
          <div className={styles.toolbarMain}>
            <input
              className={styles.searchInput}
              type="search"
              placeholder="Search pools / tokens / contracts"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setVisibleCount(PAGE_SIZE)
              }}
            />
            <div className={styles.sortControls}>
              <button
                type="button"
                className={styles.directionButton}
                onClick={() => {
                  setSortDirection((current) => (current === "desc" ? "asc" : "desc"))
                  setVisibleCount(PAGE_SIZE)
                }}
                aria-label={sortDirection === "desc" ? "Descending order" : "Ascending order"}
                title={sortDirection === "desc" ? "Descending" : "Ascending"}
              >
                <span className={styles.directionGlyph} aria-hidden="true">
                  <span className={styles.directionBars}>
                    <span className={`${styles.directionBar} ${styles.directionBarLong}`} />
                    <span className={`${styles.directionBar} ${styles.directionBarMedium}`} />
                    <span className={`${styles.directionBar} ${styles.directionBarShort}`} />
                  </span>
                  <span
                    className={`${styles.directionArrow} ${
                      sortDirection === "asc" ? styles.directionArrowAsc : ""
                    }`}
                  />
                </span>
              </button>
              <div className={styles.sortWrap} ref={sortMenuRef}>
                <button
                  type="button"
                  className={`${styles.sortButton} ${sortMenuOpen ? styles.sortButtonOpen : ""}`}
                  onClick={() => setSortMenuOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={sortMenuOpen}
                >
                  <span className={styles.sortButtonValue}>{selectedSortMetric.label}</span>
                  <span
                    className={`${styles.sortButtonChevron} ${
                      sortMenuOpen ? styles.sortButtonChevronOpen : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {sortMenuOpen ? (
                  <div className={styles.sortMenu} role="listbox" aria-label="Sort market pools">
                    {SORT_METRIC_OPTIONS.map((option) => {
                      const active = option.value === sortMetric
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`${styles.sortOption} ${active ? styles.sortOptionActive : ""}`}
                          onClick={() => {
                            if (option.value === "volume") setVolumeTick(Date.now())
                            setSortMetric(option.value)
                            setVisibleCount(PAGE_SIZE)
                            setSortMenuOpen(false)
                          }}
                        >
                          {option.label}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <div className={styles.toolbarFooter}>
            <div className={styles.meta}>
              {isLoading
                ? "Loading pools..."
                : effectiveDexFilter === "all"
                  ? `${filteredAndSorted.length} ${filteredAndSorted.length === 1 ? "pool" : "pools"}`
                  : `${filteredAndSorted.length} ${selectedDexFilter.label} ${filteredAndSorted.length === 1 ? "pool" : "pools"}`}
            </div>
            <div className={styles.timeframe}>
              {(["1h", "24h", "7d"] as Timeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`${styles.timeButton} ${timeframe === tf ? styles.timeButtonActive : ""}`}
                  onClick={() => setTimeframe(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.dexFilters} aria-label="Filter market pools by DEX">
            {mainDexFilterOptions.map((option) => {
              const active = effectiveDexFilter === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`${styles.dexFilterButton} ${
                    active ? styles.dexFilterButtonActive : ""
                  }`}
                  onClick={() => {
                    setDexFilter(option.value)
                    setVisibleCount(PAGE_SIZE)
                  }}
                  aria-pressed={active}
                >
                  <span>{option.label}</span>
                  <strong>{dexFilterCounts[option.value] ?? 0}</strong>
                </button>
              )
            })}
            {secondaryDexFilterOptions.length > 0 ? (
              <div className={styles.dexMoreWrap} ref={dexMenuRef}>
                <button
                  type="button"
                  className={`${styles.dexFilterButton} ${
                    selectedSecondaryDexFilter ? styles.dexFilterButtonActive : ""
                  } ${dexMenuOpen ? styles.dexFilterButtonOpen : ""}`}
                  onClick={() => setDexMenuOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={dexMenuOpen}
                  aria-pressed={Boolean(selectedSecondaryDexFilter)}
                >
                  <span>{selectedSecondaryDexFilter?.label ?? "More"}</span>
                  <strong>
                    {selectedSecondaryDexFilter
                      ? dexFilterCounts[selectedSecondaryDexFilter.value] ?? 0
                      : secondaryDexCount}
                  </strong>
                  <span
                    className={`${styles.dexMoreChevron} ${
                      dexMenuOpen ? styles.dexMoreChevronOpen : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {dexMenuOpen ? (
                  <div
                    className={styles.dexMoreMenu}
                    role="listbox"
                    aria-label="More DEX filters"
                  >
                    {secondaryDexFilterOptions.map((option) => {
                      const active = effectiveDexFilter === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`${styles.dexMoreOption} ${
                            active ? styles.dexMoreOptionActive : ""
                          }`}
                          onClick={() => {
                            setDexFilter(option.value)
                            setVisibleCount(PAGE_SIZE)
                            setDexMenuOpen(false)
                          }}
                        >
                          <span>{option.label}</span>
                          <strong>{dexFilterCounts[option.value] ?? 0}</strong>
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        {(isPlaceholderData || pools.some((pool) => pool.snapshotSource === "packaged")) && !isLoading ? (
          <p className={styles.snapshotNotice} role="status">
            Some pools use a saved snapshot. Live data is not available for these pools. Estimates are not execution quotes.
          </p>
        ) : null}
        {chainKey === "luna" && (hasMorePools || live.loading) && (
          <p className={styles.snapshotNotice} role="status">
            Showing loaded pools only. Search the directory or load more to compare additional pools.
          </p>
        )}
        {isLoading ? (
          <section className={`card ${styles.empty}`}>Loading market data...</section>
        ) : displayVisible.length === 0 ? (
          <section className={`card ${styles.empty}`}>
            No pool matched your search. Try another symbol or contract.
          </section>
        ) : (
          <>
            <section className={styles.grid}>
              {displayVisible.map((card, index) => {
                const pairChange = getPairChange(card, timeframe)
                const marketCapUsd = getCardMarketCapUsd(card)
                const displayPriceUsd = getCardDisplayPriceUsd(card)
                const volume = volumeMetrics.get(card.id)
                const secondaryMetric =
                  sortMetric === "volume"
                    ? {
                        label: volume?.indexedLabel ? `${timeframe} Observed vol` : `${timeframe} Vol`,
                        value: volume?.usd
                      }
                    : {
                        label: "Liquidity",
                        value: card.liquidityUsd
                      }
                const { dexName, dexVersion } = splitDexLabel(card.dexLabel)
                const provenanceTags = Array.from(
                  new Set(
                    [card.left, card.right]
                      .map((asset) => getAssetProvenanceLabel(asset, true))
                      .filter((label): label is string => Boolean(label))
                  )
                )
                return (
                  <Link
                    key={card.id}
                    to={`/market/pair/${encodeURIComponent(card.dexId)}/${encodeURIComponent(card.pairAddress)}`}
                    state={{
                      fromMarket: true,
                      marketLocation: {
                        pathname: location.pathname,
                        search: location.search,
                        hash: location.hash
                      }
                    }}
                    className={styles.poolCardLink}
                  >
                    <article className={`card ${styles.poolCard}`}>
                      <header className={styles.cardHeader}>
                        <div className={styles.pairIcons}>
                          <div className={styles.pairStack}>
                            <span className={styles.pairIconPrimary}>
                              <AssetIcon
                                symbol={card.left.symbol}
                                candidates={card.left.iconCandidates}
                                size={40}
                                priority={index < 3}
                              />
                            </span>
                            <span className={styles.pairIconSecondary}>
                              <AssetIcon
                                symbol={card.right.symbol}
                                candidates={card.right.iconCandidates}
                                size={22}
                                priority={index < 3}
                              />
                            </span>
                          </div>
                        </div>

                        <div className={styles.headerRight}>
                          <div className={styles.headerTop}>
                            <div className={styles.pairTitle}>
                              <span className={styles.pairBase}>{card.left.symbol}</span>
                              <span className={styles.pairDivider}>/</span>
                              <span className={styles.pairQuote}>{card.right.symbol}</span>
                            </div>
                            <div className={styles.rank}>#{index + 1}</div>
                          </div>

                          <div className={styles.tags}>
                            <span className={styles.dexTag}>{dexName}</span>
                            {dexVersion ? <span className={styles.dexVersionTag}>{dexVersion}</span> : null}
                            {provenanceTags.map((label) => (
                              <span key={label} className={styles.provenanceTag}>{label}</span>
                            ))}
                          </div>
                        </div>
                      </header>

                      <div className={styles.content}>
                        <div className={styles.leftMetrics}>
                          <div className={styles.metricLine}>
                            <span>Mkt Cap</span>
                            <strong>{formatUsdCompact(marketCapUsd)}</strong>
                          </div>
                          <div className={styles.metricLine}>
                            <span>{secondaryMetric.label}</span>
                            <strong>{volume?.indexedLabel ??
                              (secondaryMetric.value !== undefined ? formatUsd(secondaryMetric.value) : "--")}</strong>
                          </div>
                        </div>

                        <div className={styles.rightMetrics}>
                          <div className={styles.price}>{displayPriceUsd !== undefined ? formatUsdSmart(displayPriceUsd) : "--"}</div>
                          <div
                            className={`${styles.change} ${
                              pairChange === undefined
                                ? styles.changeFlat
                                : pairChange >= 0
                                  ? styles.changeUp
                                  : styles.changeDown
                            }`}
                          >
                            {timeframe}: {pairChange === undefined ? "--" : formatPercent(pairChange)}
                          </div>
                        </div>
                      </div>
                    </article>
                  </Link>
                )
              })}
            </section>

            {hasMore ? (
              <div className={styles.loadMoreWrap}>
                <button
                  type="button"
                  className={`uiButton uiButtonPrimary ${styles.loadMore}`}
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  Load more
                </button>
              </div>
            ) : null}
          </>
        )}
        {hasMorePools && !hasMore && !isLoading && (
          <div className={styles.loadMoreWrap}>
            <button type="button" className={`uiButton uiButtonPrimary ${styles.loadMore}`}
              onClick={() => setVisibleCount(prev => prev + PAGE_SIZE)}>
              Load more pools
            </button>
          </div>
        )}
      </div>
    </PageShell>
  )
}

export default Market
