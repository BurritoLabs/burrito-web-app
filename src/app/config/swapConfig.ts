export const GAS_PRICE_MICRO_LUNC = 28.325
export const FALLBACK_GAS_NATIVE_SWAP = 220_000
// A CW20 swap can execute both the token send hook and the pair contract. The
// previous 300k fallback produced a 525k limit for fee-bearing swaps and caused
// otherwise valid transactions to run out of gas when simulation was
// unavailable. Keep enough headroom for the complete multi-contract route.
export const FALLBACK_GAS_CW20_SWAP = 700_000
export const FALLBACK_GAS_NATIVE_FEE = 80_000
export const FALLBACK_GAS_CW20_FEE = 120_000
export const SWAP_GAS_ADJUSTMENT = 1.6
export const SWAP_FALLBACK_GAS_ADJUSTMENT = 1.25
export const SWAP_MEMO = "Swapped via Burrito Swap"
// These are exact signing policies, not slippage settings or deployment knobs.
export const PLATFORM_FEE_BPS = 50n
export const LEGACY_NATIVE_FEE_BPS = 20n
export const DEFAULT_SLIPPAGE_BPS = 50n
export const SLIPPAGE_OPTIONS = [
  { label: "0.1%", bps: 10n },
  { label: "0.5%", bps: 50n },
  { label: "1.0%", bps: 100n }
] as const
