import { parseTransactionAmount } from "../utils/transactionAmount"
import { readAssetDecimals } from "../data/assetPrecision"

export const parseBigInt = (value: string | undefined) => {
  if (!value) return 0n
  try {
    return BigInt(value)
  } catch {
    return 0n
  }
}

export const toMicroAmount = (value: string, decimals = 6) =>
  parseTransactionAmount(value, decimals) ?? 0n

export const fromMicroAmount = (value: bigint, decimals = 6) => {
  if (value <= 0n) return "0"
  if (decimals <= 0) return value.toString()
  const base = 10n ** BigInt(decimals)
  const whole = value / base
  const fraction = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "")
  return fraction ? `${whole.toString()}.${fraction}` : whole.toString()
}

// Display only: contract amounts, spread limits and fees stay in raw units.
export const formatSwapRate = (input: bigint, output: bigint, fromDecimals: number, toDecimals: number) => {
  if (input <= 0n || output <= 0n || readAssetDecimals(fromDecimals) === undefined ||
    readAssetDecimals(toDecimals) === undefined) return "--"
  const numerator = output * 10n ** BigInt(fromDecimals + 6)
  const denominator = input * 10n ** BigInt(toDecimals)
  if (numerator < denominator) return "<0.000001"
  const rounded = (numerator + denominator / 2n) / denominator
  return `${rounded / 1_000_000n}.${(rounded % 1_000_000n).toString().padStart(6, "0")}`
}
