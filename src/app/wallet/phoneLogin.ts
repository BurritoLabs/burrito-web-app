import { convertBech32Prefix } from "../utils/bech32"

const endpoint = "https://api.burrito.money/v1/wallet/pair/"
const expired = "Connection expired. Create a new code."
const unconfirmed = "Login result not received. Start a new connection to try again."
const missingResult = Symbol("missing pairing ticket")
export type PhonePrompt = { uri: string; pin: string; expiresAt: number }

async function post(
  operation: "start" | "result" | "cancel",
  payload: object,
  parent?: AbortSignal,
  timeout = 9000
) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (parent?.aborted) abort()
  parent?.addEventListener("abort", abort, { once: true })
  const timer = window.setTimeout(abort, timeout)
  try {
    const response = await fetch(endpoint + operation, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "strict-origin",
      signal: controller.signal,
    })
    if (response.status === 404 && operation === "result") return missingResult
    if (!response.ok)
      throw new Error("Browser login unavailable. Please try again later.")
    return await response.json()
  } finally {
    window.clearTimeout(timer)
    parent?.removeEventListener("abort", abort)
  }
}

function waitForBrowser(signal: AbortSignal, deadline: number) {
  return new Promise<void>((resolve) => {
    const ready = () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", ready)
      signal.removeEventListener("abort", ready)
      resolve()
    }
    const timer = window.setTimeout(ready, Math.min(2000, Math.max(0, deadline - Date.now())))
    signal.addEventListener("abort", ready, { once: true })
    document.addEventListener("visibilitychange", ready, { once: true })
  })
}

export async function loginWithPhone(
  chainId: string,
  signal: AbortSignal,
  show: (prompt: PhonePrompt) => void
) {
  if (signal.aborted || !["phoenix-1", "columbus-5"].includes(chainId))
    throw new Error(expired)
  const challenge = await post("start", { chainId }, signal)
  const { id, secret, pin, expiresAt } = challenge
  if (
    ![id, secret].every(
      (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v)
    ) ||
    id === secret ||
    typeof pin !== "string" ||
    !/^\d{6}$/.test(pin) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Date.now() ||
    expiresAt > Date.now() + 180_000
  )
    throw new Error(expired)
  // This identifier stays in the original tab. Never put it in a link, QR code or storage.
  // Older servers accept only { id, secret }, so opt in only if explicitly advertised.
  let needsCancel = true
  try {
    if (signal.aborted) throw new Error(expired)
    const receipt = challenge.resultMode === "retry-once-v1"
      ? { deliveryId: Array.from(crypto.getRandomValues(new Uint8Array(32)),
          byte => byte.toString(16).padStart(2, "0")).join("") }
      : {}
    const resultRequest = { id, secret, ...receipt }
    show({ uri: "burrito-wallet://wallet/connect/" + id, pin, expiresAt })
    let interrupted = false
    while (!signal.aborted && Date.now() < expiresAt) {
      await waitForBrowser(signal, expiresAt)
      if (signal.aborted || Date.now() >= expiresAt) break
      if (document.hidden) continue
      let result
      try {
        result = await post("result", resultRequest, signal, Math.min(9000, expiresAt - Date.now()))
      } catch (error) {
        if (signal.aborted || Date.now() >= expiresAt) break
        // A 2xx response can end partway through its JSON body. Never infer
        // a decision from a fragment, or replay a one-shot legacy response.
        // WebKit reports Response.json() parse errors as DOMException("SyntaxError").
        if (error instanceof Error && error.name === "SyntaxError") {
          if (interrupted || !("deliveryId" in receipt)) throw new Error(unconfirmed)
          interrupted = true
          continue
        }
        // iOS may drop the first fetch when Safari returns to the foreground.
        // Only recheck this ticket; don't create a new challenge or decision.
        if (error instanceof TypeError || (error instanceof Error && error.name === "AbortError")) {
          if (interrupted) throw new Error("Connection interrupted. Please check your network and try again.")
          interrupted = true
          continue
        }
        throw error
      }
      if (result === missingResult) {
        needsCancel = false
        throw new Error(interrupted && Date.now() < expiresAt ? unconfirmed : expired)
      }
      interrupted = false
      if (
        signal.aborted ||
        result.chainId !== chainId ||
        Date.now() >= expiresAt
      )
        break
      if (result.status === "pending") continue
      if (result.status === "declined") {
        needsCancel = false
        throw new Error("Connection declined.")
      }
      const address = result.address
      if (
        result.status !== "approved" ||
        typeof address !== "string" ||
        !/^terra1[a-z0-9]{38}$/.test(address) ||
        convertBech32Prefix(address, "terra") !== address
      )
        throw new Error("Invalid wallet response.")
      needsCancel = false
      return { address, name: "Burrito Wallet · Read only" }
    }
    throw new Error(expired)
  } finally {
    if (needsCancel) void post("cancel", { id, secret }).catch(() => {})
  }
}
