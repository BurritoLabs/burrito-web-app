import { CHAIN_RUNTIME_CONFIG, type SupportedChainKey } from "../config/chainConfig"
import { withRequestDeadline } from "../data/requestDeadline"

// Browsers keep same-tab recovery. A replacement native WebView has no old
// sessionStorage, so also keep one short-lived public lookup key in localStorage.
export const RECEIPT_STORAGE_KEY = "burrito:unresolved-tx:v1"
export const NATIVE_RECEIPT_STORAGE_KEY = "burrito:native-unresolved-tx:v1"
const NATIVE_RECEIPT_LIFETIME = 24 * 60 * 60 * 1000
export type ReceiptPointer = {
  chainKey: SupportedChainKey
  startedAt: number
  hash?: string
  address?: string
}

export const normalizeTxHash = (hash: unknown) =>
  typeof hash === "string" && /^[a-f0-9]{64}$/i.test(hash) ? hash.toUpperCase() : undefined

// Match the supported native protocol and the host transport. A mobile UA,
// wallet selection or browser extension alone must not enable persistence.
// Keep read-only routes independent of the signing SDK.
function isNativeWebView() {
  try {
    const bridge = window.BurritoNative
    const host = (window as Window & { ReactNativeWebView?: { postMessage?: unknown } }).ReactNativeWebView
    return bridge?.version === 1 && typeof bridge.request === "function" && typeof host?.postMessage === "function"
  } catch { return false }
}

type JournalKey = typeof RECEIPT_STORAGE_KEY | typeof NATIVE_RECEIPT_STORAGE_KEY

function parsePointer(raw: string | null, key: JournalKey): ReceiptPointer | undefined {
  if (!raw) return
  try {
    const item = JSON.parse(raw)
    if (!item || (item.chainKey !== "lunc" && item.chainKey !== "luna") ||
      !Number.isSafeInteger(item.startedAt) || item.startedAt <= 0) return
    const hash = normalizeTxHash(item.hash)
    if (key === NATIVE_RECEIPT_STORAGE_KEY) {
      const age = Date.now() - item.startedAt
      if (!hash || age < 0 || age >= NATIVE_RECEIPT_LIFETIME || Object.keys(item).length !== 3) return
      return { chainKey: item.chainKey, startedAt: item.startedAt, hash }
    }
    return { chainKey: item.chainKey, startedAt: item.startedAt, hash,
      address: typeof item.address === "string" && /^terra1[a-z0-9]{38,60}$/.test(item.address) ? item.address : undefined }
  } catch { return undefined }
}

export function readNativeReceiptPointer() {
  if (!isNativeWebView()) return
  try { return parsePointer(window.localStorage.getItem(NATIVE_RECEIPT_STORAGE_KEY), NATIVE_RECEIPT_STORAGE_KEY) }
  catch { return undefined }
}

export function readReceiptPointer(): ReceiptPointer | undefined {
  const native = readNativeReceiptPointer()
  try {
    const session = parsePointer(window.sessionStorage.getItem(RECEIPT_STORAGE_KEY), RECEIPT_STORAGE_KEY)
    return native && (!session || native.startedAt >= session.startedAt) ? native : session
  } catch { return native }
}

// Prune on mount, not inside React's lazy state initializer.
export function pruneNativeReceipt() {
  if (!isNativeWebView()) return
  try {
    const storage = window.localStorage
    const raw = storage.getItem(NATIVE_RECEIPT_STORAGE_KEY)
    if (raw !== null && !parsePointer(raw, NATIVE_RECEIPT_STORAGE_KEY) && storage.getItem(NATIVE_RECEIPT_STORAGE_KEY) === raw) {
      storage.removeItem(NATIVE_RECEIPT_STORAGE_KEY)
    }
  } catch { /* Storage can be disabled independently of sessionStorage. */ }
}

function updateStoredPointer(key: JournalKey, action: "save" | "clear", pointer: ReceiptPointer) {
  try {
    const storage = key === NATIVE_RECEIPT_STORAGE_KEY ? window.localStorage : window.sessionStorage
    const existing = parsePointer(storage.getItem(key), key)
    const hash = normalizeTxHash(pointer.hash)
    if (action === "clear") {
      if (existing && existing.chainKey === pointer.chainKey && existing.startedAt === pointer.startedAt &&
        existing.hash === hash) storage.removeItem(key)
      return
    }
    // A delayed callback may upgrade its own hashless session, but must not
    // replace a different attempt or downgrade an already recorded hash.
    if (existing && existing.startedAt > pointer.startedAt) return
    if (existing?.startedAt === pointer.startedAt &&
      (existing.chainKey !== pointer.chainKey || (existing.hash && existing.hash !== hash))) return
    const raw = JSON.stringify({ chainKey: pointer.chainKey, startedAt: pointer.startedAt, hash,
      address: key === RECEIPT_STORAGE_KEY ? pointer.address : undefined })
    if (parsePointer(raw, key)) storage.setItem(key, raw)
  } catch { /* Keep the in-memory guard and try the other store independently. */ }
}

export function saveReceiptPointer(pointer: ReceiptPointer) {
  const native = isNativeWebView()
  updateStoredPointer(RECEIPT_STORAGE_KEY, "save", native ? { ...pointer, address: undefined } : pointer)
  if (native && pointer.hash) updateStoredPointer(NATIVE_RECEIPT_STORAGE_KEY, "save", pointer)
}

export function clearReceiptPointer(pointer: ReceiptPointer) {
  updateStoredPointer(RECEIPT_STORAGE_KEY, "clear", pointer)
  if (isNativeWebView() && pointer.hash) updateStoredPointer(NATIVE_RECEIPT_STORAGE_KEY, "clear", pointer)
}

const signedListeners = new Set<(hash: string, chainId: string) => void>()
export function observeSignedTx(listener: (hash: string, chainId: string) => void) {
  signedListeners.add(listener)
  return () => { signedListeners.delete(listener) }
}
export function noteSignedTxForConfirmation(hash: string, chainId: string) {
  const normalized = normalizeTxHash(hash)
  if (normalized) for (const listener of signedListeners) listener(normalized, chainId)
}

// Read only. Missing, throttled or malformed replies do not prove execution or failure.
export async function lookupReceipt(pointer: ReceiptPointer): Promise<{code: number} | undefined> {
  const hash = normalizeTxHash(pointer.hash)
  if (!hash) return
  for (const endpoint of CHAIN_RUNTIME_CONFIG[pointer.chainKey].endpoints.lcd.slice(0, 2)) {
    try {
      // A suspended WebView may ignore abort even after receiving headers.
      // Bound both phases so a stalled request cannot lock future checks.
      const tx = await withRequestDeadline(async signal => {
        const res = await fetch(`${endpoint}/cosmos/tx/v1beta1/txs/${hash}`, {
          method: "GET", credentials: "omit", cache: "no-store", signal
        })
        return res.ok ? (await res.json())?.tx_response : undefined
      }, { timeoutMs: 4000 })
      if (normalizeTxHash(tx?.txhash) !== hash || !/^[1-9]\d*$/.test(String(tx.height)) ||
        !Number.isSafeInteger(tx.code) || tx.code < 0) continue
      return { code: tx.code }
    } catch { /* Try the next read endpoint without resubmitting anything. */ }
  }
}
