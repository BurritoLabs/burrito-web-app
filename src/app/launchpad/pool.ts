import { parseTransactionAmount } from "../utils/transactionAmount"
import { toBase64, toUtf8 } from "@cosmjs/encoding"
import { MsgExecuteContract } from "cosmjs-types/cosmwasm/wasm/v1/tx"
import { getLaunchpadConfig } from "../config/launchpadConfig"
import { queryContractSmart } from "../data/classic"
import { parseTokenAmountToBaseUnits } from "./cw20"

export const getTerraswapFactoryAddress = () =>
  getLaunchpadConfig().terraswapFactoryAddress

type NativeAssetInfo = {
  native_token: {
    denom: string
  }
}

type TokenAssetInfo = {
  token: {
    contract_addr: string
  }
}

export type TerraswapPairInfo = {
  asset_infos: Array<NativeAssetInfo | TokenAssetInfo>
  contract_addr: string
  liquidity_token?: string
  asset_decimals?: number[]
  pair_type?: Record<string, unknown>
}

type TerraswapLiquidityAsset = {
  info: NativeAssetInfo | TokenAssetInfo
  amount: string
}

type GarudaNativeAssetInfo = {
  native: string
}

type GarudaCw20AssetInfo = {
  cw20: string
}

type GarudaLiquidityAsset = {
  info: GarudaNativeAssetInfo | GarudaCw20AssetInfo
  amount: string
}

type TerraswapProvideLiquidityMsg = {
  provide_liquidity: {
    assets: TerraswapLiquidityAsset[]
    slippage_tolerance?: string
  }
}

export const buildLuncPairAssetInfos = (tokenAddress: string) => [
  {
    token: {
      contract_addr: tokenAddress
    }
  },
  {
    native_token: {
      denom: getLaunchpadConfig().nativeDenom
    }
  }
]

export const buildLuncPairCreationAssets = (
  tokenAddress: string
): TerraswapLiquidityAsset[] =>
  buildLuncPairAssetInfos(tokenAddress).map((info) => ({
    info,
    amount: "0"
  }))

const isMissingPairError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message.includes("PairInfoRaw not found") ||
    message.includes("not found") ||
    message.includes("No pair")
  )
}

export const fetchTerraswapLuncPair = async (tokenAddress: string) => {
  const config = getLaunchpadConfig()
  try {
    return await queryContractSmart<TerraswapPairInfo>(
      config.terraswapFactoryAddress,
      {
        pair: {
          asset_infos: buildLuncPairAssetInfos(tokenAddress)
        }
      }
    )
  } catch (error) {
    if (isMissingPairError(error)) return null
    throw error
  }
}

export const fetchTerraswapPairInfo = async (pairAddress: string) =>
  queryContractSmart<TerraswapPairInfo>(pairAddress, { pair: {} })

export const waitForTerraswapLuncPair = async (
  tokenAddress: string,
  attempts = 5
) => {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const pair = await fetchTerraswapLuncPair(tokenAddress)
    if (pair) return pair
    if (attempt < attempts - 1) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1200))
    }
  }
  return null
}

export const buildCreateTerraswapLuncPairMessage = (
  sender: string,
  tokenAddress: string
) => {
  const config = getLaunchpadConfig()
  return {
    typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
    value: MsgExecuteContract.fromPartial({
      sender,
      contract: config.terraswapFactoryAddress,
      msg: toUtf8(
        JSON.stringify({
          create_pair: {
            assets: buildLuncPairCreationAssets(tokenAddress)
          }
        })
      ),
      funds: []
    })
  }
}

export const parseLuncAmountToBaseUnits = (value: string) =>
  parseTokenAmountToBaseUnits(
    value,
    6,
    `${getLaunchpadConfig().nativeSymbol} amount`
  )

export const formatSlippageTolerance = (percentValue: string) => {
  const normalized = percentValue.trim()
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new Error("Slippage must be a positive number.")
  }

  const ppm = parseTransactionAmount(normalized, 4)
  if (ppm === undefined) throw new Error("Use at most 4 decimal places for slippage.")
  if (ppm <= 0n || ppm > 500_000n) {
    throw new Error("Slippage must be greater than 0% and no more than 50%.")
  }

  return "0." + ppm.toString().padStart(6, "0").replace(/0+$/, "")
}

export const buildIncreaseAllowanceMessage = ({
  sender,
  tokenAddress,
  spender,
  amount
}: {
  sender: string
  tokenAddress: string
  spender: string
  amount: string
}) => ({
  typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
  value: MsgExecuteContract.fromPartial({
    sender,
    contract: tokenAddress,
    msg: toUtf8(
      JSON.stringify({
        increase_allowance: {
          spender,
          amount
        }
      })
    ),
    funds: []
  })
})

export const buildProvideTerraswapLiquidityMessage = ({
  sender,
  pairAddress,
  tokenAddress,
  tokenAmount,
  luncAmount,
  slippageTolerance
}: {
  sender: string
  pairAddress: string
  tokenAddress: string
  tokenAmount: string
  luncAmount: string
  slippageTolerance?: string
}) => {
  const config = getLaunchpadConfig()
  const msg: TerraswapProvideLiquidityMsg = {
    provide_liquidity: {
      assets: [
        {
          info: {
            token: {
              contract_addr: tokenAddress
            }
          },
          amount: tokenAmount
        },
        {
          info: {
            native_token: {
              denom: config.nativeDenom
            }
          },
          amount: luncAmount
        }
      ]
    }
  }

  if (slippageTolerance) {
    msg.provide_liquidity.slippage_tolerance = slippageTolerance
  }

  return {
    typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
    value: MsgExecuteContract.fromPartial({
      sender,
      contract: pairAddress,
      msg: toUtf8(JSON.stringify(msg)),
      funds: [
          {
            denom: config.nativeDenom,
          amount: luncAmount
        }
      ]
    })
  }
}

export const buildProvideStandardLiquidityMessage = ({
  sender,
  pairAddress,
  assets,
  slippageTolerance
}: {
  sender: string
  pairAddress: string
  assets: TerraswapLiquidityAsset[]
  slippageTolerance?: string
}) => {
  const msg: TerraswapProvideLiquidityMsg = {
    provide_liquidity: {
      assets
    }
  }

  if (slippageTolerance) {
    msg.provide_liquidity.slippage_tolerance = slippageTolerance
  }

  return {
    typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
    value: MsgExecuteContract.fromPartial({
      sender,
      contract: pairAddress,
      msg: toUtf8(JSON.stringify(msg)),
      funds: assets
        .flatMap((asset) =>
          "native_token" in asset.info
            ? [
                {
                  denom: asset.info.native_token.denom,
                  amount: asset.amount
                }
              ]
            : []
        )
        .sort((first, second) => first.denom.localeCompare(second.denom))
    })
  }
}

export const buildProvideGarudaLiquidityMessage = ({
  sender,
  pairAddress,
  asset1,
  asset2,
  minLiquidity = "0"
}: {
  sender: string
  pairAddress: string
  asset1: GarudaLiquidityAsset
  asset2: GarudaLiquidityAsset
  minLiquidity?: string
}) => ({
  typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
  value: MsgExecuteContract.fromPartial({
    sender,
    contract: pairAddress,
    msg: toUtf8(
      JSON.stringify({
        provide_liquidity: {
          min_liquidity: minLiquidity,
          asset1_amount: asset1.amount,
          asset2_amount: asset2.amount
        }
      })
    ),
    funds: [asset1, asset2]
      .flatMap((asset) =>
        "native" in asset.info
          ? [
              {
                denom: asset.info.native,
                amount: asset.amount
              }
            ]
          : []
      )
      .sort((first, second) => first.denom.localeCompare(second.denom))
  })
})

export const buildWithdrawTerraswapLiquidityMessage = ({
  sender,
  pairAddress,
  lpTokenAddress,
  lpAmount
}: {
  sender: string
  pairAddress: string
  lpTokenAddress: string
  lpAmount: string
}) => ({
  typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
  value: MsgExecuteContract.fromPartial({
    sender,
    contract: lpTokenAddress,
    msg: toUtf8(
      JSON.stringify({
        send: {
          contract: pairAddress,
          amount: lpAmount,
          msg: toBase64(
            toUtf8(
              JSON.stringify({
                withdraw_liquidity: {}
              })
            )
          )
        }
      })
    ),
    funds: []
  })
})

export const buildWithdrawGarudaLiquidityMessage = ({
  sender,
  pairAddress,
  lpAmount
}: {
  sender: string
  pairAddress: string
  lpAmount: string
}) => ({
  typeUrl: "/cosmwasm.wasm.v1.MsgExecuteContract",
  value: MsgExecuteContract.fromPartial({
    sender,
    contract: pairAddress,
    msg: toUtf8(
      JSON.stringify({
        withdraw_liquidity: {
          lp_amount: lpAmount,
          min_asset1: "0",
          min_asset2: "0"
        }
      })
    ),
    funds: []
  })
})
