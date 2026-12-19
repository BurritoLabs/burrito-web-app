import { useQuery } from "@tanstack/react-query"
import { useAppChain } from "../../app/appChainContext"
import { fetchMarketDexPairs, fetchPackagedMarketSnapshot, fetchPhoenixRegistry } from "../../app/data/market"

export function useMarketDirectory() {
  const { chain, chainKey } = useAppChain()
  const { data: snapshot } = useQuery({
    queryKey: ["market", chain.chainId, "packaged-snapshot"],
    queryFn: () => fetchPackagedMarketSnapshot(chain.chainId),
    enabled: chainKey === "lunc",
    staleTime: Infinity
  })
  const { data: registry } = useQuery({
    queryKey: ["market", chain.chainId, "registry"],
    queryFn: fetchPhoenixRegistry,
    enabled: chainKey === "luna",
    retry: false,
    staleTime: 10 * 60_000
  })
  const catalog = useQuery({
    queryKey: ["market", chain.chainId, "pairs"],
    queryFn: fetchMarketDexPairs,
    placeholderData: snapshot?.pairs ?? registry,
    staleTime: 10 * 60_000,
    refetchInterval: 20 * 60_000
  })
  return { catalog, snapshot, pairs: catalog.data ?? snapshot?.pairs ?? registry ?? [] }
}
