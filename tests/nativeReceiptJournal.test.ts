import { afterEach, describe, expect, it, vi } from "vitest"
import {
  NATIVE_RECEIPT_STORAGE_KEY as nativeKey, RECEIPT_STORAGE_KEY as sessionKey,
  clearReceiptPointer, pruneNativeReceipt, readReceiptPointer, saveReceiptPointer
} from "../src/app/tx/receiptJournal"

const hash = "AB".repeat(32)
const receipt = { chainKey: "lunc" as const, hash, startedAt: Date.now() - 1000 }
const address = "terra1" + "a".repeat(38)
const storage = () => {
  const data = new Map<string, string>()
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, raw: string) => { data.set(key, raw) }),
    removeItem: vi.fn((key: string) => { data.delete(key) })
  }
}

function webView() {
  const host = {
    BurritoNative: { version: 1, request: vi.fn() },
    ReactNativeWebView: { postMessage: vi.fn() },
    localStorage: storage(), sessionStorage: storage()
  }
  vi.stubGlobal("window", host)
  return host
}

afterEach(() => vi.unstubAllGlobals())

describe("native WebView receipt journal", () => {
  it("keeps only a canonical public lookup key after a hash arrives, even if the session is lost", () => {
    const host = webView()
    const input = { ...receipt, address, hash: undefined, label: "not part of a receipt", payload: "ignored" }
    saveReceiptPointer(input)
    saveReceiptPointer({ ...input, hash: "bad" })
    expect(host.localStorage.setItem).not.toHaveBeenCalled()
    saveReceiptPointer({ ...input, hash: hash.toLowerCase() })
    expect(JSON.parse(host.localStorage.getItem(nativeKey)!)).toStrictEqual(receipt)
    expect(JSON.parse(host.sessionStorage.getItem(sessionKey)!)).toStrictEqual(receipt)
    host.sessionStorage = storage()
    expect(readReceiptPointer()).toStrictEqual(receipt)
    expect(host.BurritoNative.request).not.toHaveBeenCalled()
    expect(host.ReactNativeWebView.postMessage).not.toHaveBeenCalled()
    clearReceiptPointer(receipt)
    expect(readReceiptPointer()).toBeUndefined()
  })

  it.each([
    {}, { BurritoNative: { version: 1, request: vi.fn() } },
    { ReactNativeWebView: { postMessage: vi.fn() } },
    { BurritoNative: { version: 2, request: vi.fn() }, ReactNativeWebView: { postMessage: vi.fn() } },
    { BurritoNative: { version: 1 }, ReactNativeWebView: { postMessage: vi.fn() } }
  ])("keeps browsers and unsupported bridges session-only (%#)", bridge => {
    const local = vi.fn(() => storage())
    vi.stubGlobal("window", { ...bridge, sessionStorage: storage(), get localStorage() { return local() } })
    saveReceiptPointer({ ...receipt, address })
    expect(readReceiptPointer()).toEqual({ ...receipt, address })
    pruneNativeReceipt()
    clearReceiptPointer(receipt)
    expect(readReceiptPointer()).toBeUndefined()
    expect(local).not.toHaveBeenCalled()
  })

  it.each([
    "{", "null", JSON.stringify({ ...receipt, hash: undefined }), JSON.stringify({ ...receipt, hash: "?" }),
    JSON.stringify({ ...receipt, address }), JSON.stringify({ ...receipt, chainKey: "other" }),
    JSON.stringify({ ...receipt, startedAt: Date.now() - 86_400_000 }),
    JSON.stringify({ ...receipt, startedAt: Date.now() + 86_400_000 }),
    JSON.stringify({ ...receipt, startedAt: "1" })
  ])("ignores malformed, expired or overbroad native records and prunes on mount (%#)", raw => {
    const host = webView()
    host.localStorage.setItem(nativeKey, raw)
    expect(readReceiptPointer()).toBeUndefined()
    expect(host.localStorage.removeItem).not.toHaveBeenCalled()
    pruneNativeReceipt()
    expect(host.localStorage.getItem(nativeKey)).toBeNull()
  })

  it("does not clear or replace a newer receipt with stale or conflicting results", () => {
    const host = webView()
    const latest = { ...receipt, startedAt: receipt.startedAt + 1 }
    saveReceiptPointer(receipt)
    saveReceiptPointer(latest)
    for (const stale of [receipt, { ...latest, chainKey: "luna" as const },
      { ...latest, hash: "CD".repeat(32) }, { ...latest, hash: undefined }]) {
      clearReceiptPointer(stale)
      saveReceiptPointer(stale)
      expect(JSON.parse(host.localStorage.getItem(nativeKey)!)).toStrictEqual(latest)
      expect(JSON.parse(host.sessionStorage.getItem(sessionKey)!)).toStrictEqual(latest)
    }
    clearReceiptPointer(latest)
    expect(readReceiptPointer()).toBeUndefined()
  })

  it.each(["sessionStorage", "localStorage"] as const)("continues with the other store if %s is blocked", blocked => {
    const host = webView()
    Object.defineProperty(host, blocked, { get() { throw new Error("disabled") } })
    saveReceiptPointer(receipt)
    expect(readReceiptPointer()).toEqual(receipt)
    pruneNativeReceipt()
    clearReceiptPointer(receipt)
    expect(readReceiptPointer()).toBeUndefined()
  })

  it("tolerates denied writes and removals without treating the outcome as confirmed", () => {
    const host = webView()
    for (const store of [host.localStorage, host.sessionStorage]) {
      store.setItem.mockImplementationOnce(() => { throw new Error("no space") })
      store.removeItem.mockImplementationOnce(() => { throw new Error("denied") })
    }
    saveReceiptPointer(receipt)
    expect(readReceiptPointer()).toBeUndefined()
    saveReceiptPointer(receipt)
    clearReceiptPointer(receipt)
    expect(readReceiptPointer()).toEqual(receipt)
  })
})
