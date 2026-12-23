import { expect, it } from "vitest"
import { chainRegistryChainToKeplr, extractVersion } from "@chain-registry/keplr"
import { COSMOS_KIT_ASSET_LISTS, COSMOS_KIT_CHAINS } from "../src/app/wallet/cosmosKit"

it.each(["columbus-5", "phoenix-1"])("preserves Keplr suggestions for %s", id => {
  const chain = COSMOS_KIT_CHAINS.find(item => item.chain_id === id)!
  const info = chainRegistryChainToKeplr(chain, COSMOS_KIT_ASSET_LISTS)
  expect(info.chainId).toBe(id)
  expect(info.bip44.coinType).toBe(330)
  expect(info.rpc).toBe(chain.apis?.rpc?.[0].address)
  expect(info.rest).toBe(chain.apis?.rest?.[0].address)
  expect(info.bech32Config).toEqual({
    bech32PrefixAccAddr: "terra", bech32PrefixAccPub: "terrapub",
    bech32PrefixValAddr: "terravaloper", bech32PrefixValPub: "terravaloperpub",
    bech32PrefixConsAddr: "terravalcons", bech32PrefixConsPub: "terravalconspub"
  })
  expect(info.stakeCurrency).toMatchObject({ coinMinimalDenom: "uluna", coinDecimals: 6 })
  const fee = info.feeCurrencies.find(item => item.coinMinimalDenom === "uluna")
  expect(fee?.gasPriceStep?.average).toBe(chain.fees?.fee_tokens.find(item => item.denom === "uluna")?.average_gas_price)
})

it("respects alternate prefixes and explicit endpoints without a signer", () => {
  const chain = { ...COSMOS_KIT_CHAINS[0], bech32_prefix: "cosmos" }
  const info = chainRegistryChainToKeplr(chain, [], { getRpcEndpoint: () => "https://rpc.invalid" })
  expect(info.rpc).toBe("https://rpc.invalid")
  expect(info.bech32Config.bech32PrefixValAddr).toBe("cosmosvaloper")
  expect(info.feeCurrencies).toEqual([])
  expect(extractVersion("v0.45")).toBe("0.45.0")
})
