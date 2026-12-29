import { LEGACY_NATIVE_FEE_BPS, PLATFORM_FEE_BPS } from "../config/swapConfig"
import type { WalletConnectorId } from "../wallet/WalletContext"

// Older embedded wallets can only review a 20 bps Web swap. Never accept a
// caller-defined rate, and never retry at a different price after rejection.
export function swapFeeBps(connectorId?: WalletConnectorId) {
  if (connectorId && connectorId !== "burrito-native") return PLATFORM_FEE_BPS
  try {
    const bridge = typeof window === "undefined" ? undefined : window.BurritoNative
    if (bridge?.version === 1 && typeof bridge.request === "function") {
      return bridge.swapFeeBps === Number(PLATFORM_FEE_BPS)
        ? PLATFORM_FEE_BPS
        : LEGACY_NATIVE_FEE_BPS
    }
  } catch {
    // A broken injection cannot opt a native signer into the new fee.
  }
  return connectorId === "burrito-native" ? LEGACY_NATIVE_FEE_BPS : PLATFORM_FEE_BPS
}

export function swapInputAmounts(input: bigint, bps: ReturnType<typeof swapFeeBps>) {
  const fee = (input * bps) / 10_000n
  return { fee, offer: input - fee }
}
