import type { WalletConnectorId } from "../wallet/WalletContext"

// Each validator adds one MsgWithdrawDelegatorReward. The native wallet
// accepts up to eight messages in one transaction (transactionSigning.ts).
export const rewardValidatorLimit = (connectorId?: WalletConnectorId) =>
  connectorId === "burrito-native" ? 8 : Infinity

export const resolveRewardSelection = (
  eligible: string[],
  choice: string[] | undefined,
  limit: number
) => {
  if (!choice) return eligible.length > limit ? [] : eligible
  // If a selected validator loses its rewards, require a new choice rather
  // than sending a partial selection or adding newly eligible validators.
  return choice.every((address) => eligible.includes(address)) ? choice : []
}

export const toggleRewardValidator = (selected: string[], address: string, limit: number) => {
  if (selected.includes(address)) return selected.filter((item) => item !== address)
  return selected.length >= limit ? selected : [...selected, address]
}

export const WITHDRAW_REWARDS_DEFAULT_FEE_GAS = 180_000
export const WITHDRAW_REWARD_MSG_GAS = 70_000
export const WITHDRAW_COMMISSION_DEFAULT_FEE_GAS = 220_000
export const WITHDRAW_GAS_PRICE_MICRO_LUNC = 28.325
export const WITHDRAW_SUBMIT_GAS_ADJUSTMENT = 1.6
export const WITHDRAW_SIMULATION_FALLBACK_GAS_MULTIPLIER = 1.35

export const getRewardsFallbackGas = (validatorCount: number) =>
  WITHDRAW_REWARDS_DEFAULT_FEE_GAS + validatorCount * WITHDRAW_REWARD_MSG_GAS

export const buildWithdrawTxFee = (
  gas: number,
  denom: string,
  gasPrice = WITHDRAW_GAS_PRICE_MICRO_LUNC
) => ({
  amount: [
    {
      amount: Math.ceil(gas * gasPrice).toString(),
      denom
    }
  ],
  gas: String(gas)
})
