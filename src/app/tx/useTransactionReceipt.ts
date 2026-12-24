import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { QueryClientContext } from "@tanstack/react-query"
import { CHAIN_RUNTIME_CONFIG, type SupportedChainKey } from "../config/chainConfig"
import type { TxState, WalletConnectorId } from "../wallet/WalletContext"
import { isTxConfirmationUnknown, TxNotStartedError } from "./broadcastOutcome"
import { tryAcquireBrowserSubmissionLock } from "./browserSubmissionLock"
import { classifyTxError, recordTxDiagnostic } from "./txDiagnostics"
import {
  clearReceiptPointer, lookupReceipt, normalizeTxHash, observeSignedTx, pruneNativeReceipt,
  readNativeReceiptPointer, readReceiptPointer, saveReceiptPointer
} from "./receiptJournal"

export function useTransactionReceipt(chainKey: SupportedChainKey, address?: string, connectorId?: WalletConnectorId) {
  const queryClient = useContext(QueryClientContext)
  const [txState, setState] = useState<TxState>(() => {
    const pointer = readReceiptPointer()
    return pointer ? { status: "unconfirmed", ...pointer } : { status: "idle" }
  })
  const current = useRef(txState)
  const lease = useRef<(() => void) | undefined>(undefined)
  const claiming = useRef(false)
  const mount = useRef(0)
  const checking = useRef<{key: string; done: Promise<void>} | undefined>(undefined)
  // Reclaim protection after a refresh with an unresolved receipt. Never wait
  // for a busy lock, and never release solely because Keplr hid this tab.
  useEffect(() => {
    const generation = ++mount.current
    pruneNativeReceipt()
    if (current.current.status === "unconfirmed" && !lease.current) {
      // StrictMode immediately retires its first mount; don't race that
      // speculative mount against the real owner's non-queued acquisition.
      queueMicrotask(async () => {
        if (mount.current !== generation || current.current.status !== "unconfirmed") return
        const result = await tryAcquireBrowserSubmissionLock()
        if (result.kind !== "acquired") return
        if (mount.current !== generation || current.current.status !== "unconfirmed" || lease.current) result.release()
        else lease.current = result.release
      })
    }
    return () => {
      mount.current = generation + 1
      checking.current = undefined
      // A pending operation may still settle after unmount; its own callbacks
      // release the lease (or the browser releases it on document destruction).
      // An unresolved receipt is restored by the next provider instance.
      if (current.current.status !== "pending") { lease.current?.(); lease.current = undefined }
    }
  }, [])
  const update = useCallback((next: TxState) => {
    const prev = current.current
    current.current = next
    if (next.status !== "pending" && next.status !== "unconfirmed") {
      if ((prev.status === "pending" || prev.status === "unconfirmed") && prev.chainKey && prev.startedAt) {
        clearReceiptPointer({ chainKey: prev.chainKey, startedAt: prev.startedAt, hash: prev.hash })
      }
      lease.current?.()
      lease.current = undefined
    } else if (next.chainKey && next.startedAt &&
      (next.startedAt !== prev.startedAt || next.chainKey !== prev.chainKey || next.hash !== prev.hash)) {
      // Hiding or reopening a reminder is not a fresh submission.
      saveReceiptPointer({ chainKey: next.chainKey, address: next.address, startedAt: next.startedAt, hash: next.hash })
    }
    setState(next)
  }, [])
  const showTxReceipt = useCallback(() => {
    if (current.current.hidden) update({ ...current.current, hidden: false })
  }, [update])
  const startTx = useCallback(async (label?: string) => {
    if (current.current.status === "pending" || current.current.status === "unconfirmed") {
      showTxReceipt()
      return false
    }
    if (claiming.current) return false
    claiming.current = true
    const generation = mount.current
    const result = await tryAcquireBrowserSubmissionLock()
    claiming.current = false
    if (generation !== mount.current) {
      if (result.kind === "acquired") result.release()
      return false
    }
    if (result.kind !== "acquired") {
      update({ status: "blocked", error: result.kind === "busy"
        ? "Another Burrito tab is handling a transaction. Return to that tab to check the result. Nothing was sent from this tab."
        : "This browser could not verify that another Burrito tab is not submitting. No transaction was sent from this tab." })
      return false
    }
    lease.current = result.release
    // A preceding WebView may have recorded a hash after this view mounted
    // but before it released its submission lock. Never queue or replay a tap.
    const unresolved = readNativeReceiptPointer()
    if (unresolved) {
      update({ status: "unconfirmed", ...unresolved })
      return false
    }
    update({ status: "pending", chainKey, address, label, startedAt: Date.now() })
    recordTxDiagnostic({ phase: "start", label, connectorId, accountAddress: address })
    return true
  }, [address, chainKey, connectorId, showTxReceipt, update])
  const setTxPhase = useCallback((phase: "signing" | "confirming") => {
    const prev = current.current
    if (prev.status === "pending" && prev.phase !== phase) update({ ...prev, phase })
  }, [update])
  useEffect(() => observeSignedTx((hash, chainId) => {
    const prev = current.current
    if (prev.status === "pending" && prev.chainKey &&
      CHAIN_RUNTIME_CONFIG[prev.chainKey].chain.chainId === chainId && (!prev.hash || prev.hash === hash)) {
      update({ ...prev, hash, phase: "confirming" })
    }
  }), [update])
  const finishTx = useCallback((hash?: string) => {
    const prev = current.current
    if (prev.status !== "pending") return
    const resultHash = normalizeTxHash(hash) ?? prev.hash
    recordTxDiagnostic({ phase: "success", label: prev.label, connectorId, accountAddress: prev.address,
      txHash: resultHash, durationMs: prev.startedAt ? Date.now() - prev.startedAt : undefined })
    update({ ...prev, status: "success", hash: resultHash })
  }, [connectorId, update])
  const failTx = useCallback((error?: unknown) => {
    const prev = current.current
    if (prev.status !== "pending") return
    if (error instanceof TxNotStartedError && !prev.hash) {
      update({ status: "blocked", error: error.message })
      return
    }
    if (isTxConfirmationUnknown(error)) {
      const sameChain = !error.chainId || (prev.chainKey && CHAIN_RUNTIME_CONFIG[prev.chainKey].chain.chainId === error.chainId)
      update({ ...prev, status: "unconfirmed", hash: prev.hash ?? (sameChain ? normalizeTxHash(error.txHash) : undefined) })
      return
    }
    const info = classifyTxError(error, "Transaction failed")
    recordTxDiagnostic({ phase: "failure", label: prev.label, connectorId, accountAddress: prev.address,
      category: info.category, message: info.userMessage, rawMessage: info.rawMessage,
      durationMs: prev.startedAt ? Date.now() - prev.startedAt : undefined })
    update({ ...prev, status: "error", error: info.userMessage })
  }, [connectorId, update])
  const clearTx = useCallback(() => {
    const prev = current.current
    if (prev.status === "pending") return
    update(prev.status === "unconfirmed" ? { ...prev, hidden: true } : { status: "idle" })
  }, [update])
  const acknowledgeTxReview = useCallback(() => {
    if (current.current.status === "unconfirmed") update({ status: "idle" })
  }, [update])
  const checkTxReceipt = useCallback(async () => {
    const prev = current.current
    if (prev.status !== "unconfirmed" || !prev.hash || !prev.chainKey || !prev.startedAt) return
    const pointer = { chainKey: prev.chainKey, startedAt: prev.startedAt, hash: prev.hash }
    const key = `${pointer.chainKey}:${pointer.hash}:${pointer.startedAt}`
    if (checking.current?.key === key) return checking.current.done
    const done = lookupReceipt(pointer).then(receipt => {
      const now = current.current
      if (!receipt || checking.current?.done !== done || now.status !== "unconfirmed" || now.hash !== prev.hash ||
        now.chainKey !== prev.chainKey || now.startedAt !== prev.startedAt) return
      update({ ...now, hidden: false, status: receipt.code === 0 ? "success" : "error",
        error: receipt.code === 0 ? undefined : `The chain included this transaction, but execution failed (code ${receipt.code}).` })
      // A recovered transfer bypasses the submitter's normal success handler.
      // Refresh the original sender only; even failed execution can cost gas.
      const sender = now.address ?? (pointer.chainKey === chainKey ? address : undefined)
      if (queryClient && sender) {
        const chainId = CHAIN_RUNTIME_CONFIG[pointer.chainKey].chain.chainId
        void Promise.allSettled([
          queryClient.invalidateQueries({ queryKey: ["wallet", chainId, "balances", sender] }),
          queryClient.invalidateQueries({ queryKey: ["cw20-balances", chainId, sender] })
        ])
      }
    }).finally(() => { if (checking.current?.done === done) checking.current = undefined })
    checking.current = { key, done }
    return done
  }, [address, chainKey, queryClient, update])
  useEffect(() => {
    if (txState.status !== "unconfirmed" || !txState.hash) return
    // The original timers may expire while Keplr is in the foreground or
    // while the network is offline. Re-arm only a bounded read-only window.
    let timers: number[] = []
    const stop = () => {
      timers.forEach(id => window.clearTimeout(id))
      timers = []
    }
    const read = () => {
      if (document.visibilityState === "visible") void checkTxReceipt()
    }
    const resume = () => {
      stop()
      if (document.visibilityState !== "visible") return
      read()
      timers = [10_000, 30_000].map(ms => window.setTimeout(read, ms))
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) resume() }
    resume()
    document.addEventListener("visibilitychange", resume)
    window.addEventListener("online", resume)
    window.addEventListener("pageshow", restore)
    return () => {
      stop()
      document.removeEventListener("visibilitychange", resume)
      window.removeEventListener("online", resume)
      window.removeEventListener("pageshow", restore)
    }
  }, [checkTxReceipt, txState.status, txState.hash, txState.chainKey, txState.startedAt])
  return { txState, startTx, setTxPhase, finishTx, failTx, clearTx, showTxReceipt, checkTxReceipt, acknowledgeTxReview }
}
