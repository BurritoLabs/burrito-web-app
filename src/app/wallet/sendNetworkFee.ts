import { calculateFee, GasPrice } from "@cosmjs/stargate"

// Match the signing client's automatic fee, but check the available funds
// before asking a mobile wallet to sign. Pass this exact fee to the signer.
export function calculateSendFee(simulatedGas: number, gasPrice: number, denom: string) {
  const gas = Math.round(1.4 * simulatedGas)
  if (!Number.isSafeInteger(simulatedGas) || simulatedGas <= 0 || !Number.isSafeInteger(gas) ||
      !Number.isFinite(gasPrice) || gasPrice <= 0) {
    throw new Error("Unable to verify the network fee. No transaction was signed.")
  }
  const fee = calculateFee(gas, GasPrice.fromString(`${gasPrice}${denom}`))
  return { gas: fee.gas, amount: [...fee.amount] }
}

export function availableForFee(
  balance: bigint, amount: bigint, nativeBalance: bigint, nativeTransfer: boolean
) {
  return nativeTransfer ? balance - amount : nativeBalance
}
