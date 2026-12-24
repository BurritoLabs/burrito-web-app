import { readAssetDecimals } from "../data/assetPrecision"

// Reject ambiguous pasted input rather than deleting signs, grouping separators
// or nonzero digits. Optional form fields distinguish blank from invalid input.
export function parseTransactionAmount(value: string, precision: number | undefined) {
  const decimals = readAssetDecimals(precision)
  const text = value.trim()
  if (decimals === undefined || text.length > 512 || !/^(?:\d+\.?\d*|\.\d+)$/.test(text)) return undefined
  const [whole, fraction = ""] = text.split(".")
  if (fraction.length > decimals) return undefined
  return BigInt((whole || "0") + fraction.padEnd(decimals, "0"))
}

export function amountInputError(value: string, precision: number | undefined) {
  if (!value.trim() || precision === undefined || parseTransactionAmount(value, precision) !== undefined) return undefined
  if (value.includes(",")) return "Use a period for decimals and omit thousands separators."
  if (/^\d*\.\d+$/.test(value.trim())) {
    return precision === 0 ? "Enter a whole number." : `Enter at most ${precision} decimal places.`
  }
  return "Enter a non-negative amount using digits and a single decimal point."
}

export const toNativeUnits = (value: string) => (parseTransactionAmount(value, 6) ?? 0n).toString()
