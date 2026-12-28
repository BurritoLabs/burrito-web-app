import { describe, it, expect, vi, afterEach } from "vitest"
import { loginWithPhone } from "../src/app/wallet/phoneLogin"
import {
  getOfflineSignerForConnector, getAminoOfflineSignerForConnector
} from "../src/app/wallet/walletAdapters"
import { isKnownWalletConnectorId } from "../src/app/wallet/walletMeta"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("read-only iPhone login", () => {
  it("does not replay malformed replies on legacy one-shot servers", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("document", new EventTarget())
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({
        id: "a".repeat(64), secret: "b".repeat(64), pin: "000123", expiresAt: Date.now() + 120000,
      }))
      .mockResolvedValueOnce(new Response('{"status":"approved"'))
      .mockResolvedValueOnce(Response.json({ status: "cancelled" }))
    vi.stubGlobal("fetch", post)
    const result = expect(loginWithPhone("columbus-5", new AbortController().signal, vi.fn()))
      .rejects.toThrow(/not received/)
    await vi.advanceTimersByTimeAsync(5000)
    await result
    expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["start", "result", "cancel"])
  })
  it.each(["approved", "declined", "incomplete", "webkit"])(
    "rechecks an incomplete response on resume with only the original receipt: %s",
    async decision => {
      vi.useFakeTimers()
      vi.stubGlobal("window", globalThis)
      const tab = Object.assign(new EventTarget(), { hidden: false })
      vi.stubGlobal("document", tab)
      const challenge = {
        id: "1".repeat(64), secret: "2".repeat(64), pin: "000123",
        expiresAt: Date.now() + 120000, resultMode: "retry-once-v1",
      }
      const address = "terra19g4z52329g4z52329g4z52329g4z52328va4ma"
      const incomplete = () => new Response('{"status":"appro', {
        headers: { "Content-Type": "application/json" },
      })
      const post = vi.fn().mockResolvedValueOnce(Response.json(challenge))
      if (decision === "webkit") {
        const fragment = incomplete()
        vi.spyOn(fragment, "json").mockRejectedValue(new DOMException("Incomplete JSON", "SyntaxError"))
        post.mockResolvedValueOnce(fragment)
      } else post.mockResolvedValueOnce(incomplete())
      const status = decision === "webkit" ? "approved" : decision
      post
        .mockResolvedValueOnce(decision === "incomplete" ? incomplete()
          : Response.json({ status, address, chainId: "columbus-5" }))
        .mockResolvedValue(Response.json({ status: "cancelled" }))
      vi.stubGlobal("fetch", post)
      const show = vi.fn()
      const outcome = loginWithPhone("columbus-5", new AbortController().signal, show)
        .catch((error: Error) => error.message)
      await vi.advanceTimersByTimeAsync(100)
      tab.hidden = true
      tab.dispatchEvent(new Event("visibilitychange"))
      await vi.advanceTimersByTimeAsync(18000)
      expect(post).toHaveBeenCalledTimes(1)
      tab.hidden = false
      tab.dispatchEvent(new Event("visibilitychange"))
      await vi.advanceTimersByTimeAsync(4100)
      if (status === "approved")
        expect(await outcome).toEqual({ address, name: "Burrito Wallet · Read only" })
      else expect(await outcome).toMatch(decision === "declined" ? /declined/ : /not received/)
      expect(show).toHaveBeenCalledTimes(1)
      expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(
        decision === "incomplete" ? ["start", "result", "result", "cancel"] : ["start", "result", "result"]
      )
      expect(post.mock.calls[1][1].body).toEqual(post.mock.calls[2][1].body)
      expect(JSON.parse(post.mock.calls[1][1].body).deliveryId).toMatch(/^[a-f0-9]{64}$/)
    }
  )
  it.each(["approved", "declined", "missing", "legacy"])(
    "recovers or reports a dropped terminal response without another approval: %s",
    async state => {
      vi.useFakeTimers()
      vi.stubGlobal("window", globalThis)
      vi.stubGlobal("document", new EventTarget())
      const id = "a".repeat(64), secret = "b".repeat(64)
      const address = "terra19g4z52329g4z52329g4z52329g4z52328va4ma"
      const post = vi.fn()
        .mockResolvedValueOnce(Response.json({
          id, secret, pin: "001234", expiresAt: Date.now() + 120000,
          resultMode: state === "legacy" ? undefined : "retry-once-v1",
        }))
        .mockRejectedValueOnce(new TypeError("Response dropped"))
        .mockResolvedValueOnce(state === "missing" || state === "legacy"
          ? new Response(null, { status: 404 })
          : Response.json({ status: state, address, chainId: "phoenix-1" }))
      vi.stubGlobal("fetch", post)
      const show = vi.fn()
      const login = loginWithPhone("phoenix-1", new AbortController().signal, show)
      const check = state === "approved"
        ? expect(login).resolves.toEqual({ address, name: "Burrito Wallet · Read only" })
        : expect(login).rejects.toThrow(state === "declined" ? /declined/ : /not received/)
      await vi.advanceTimersByTimeAsync(4100)
      await check
      expect(show).toHaveBeenCalledTimes(1)
      expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["start", "result", "result"])
      const request = JSON.parse(post.mock.calls[1][1].body)
      expect(JSON.parse(post.mock.calls[2][1].body)).toEqual(request)
      if (state === "legacy") expect(request).toEqual({ id, secret })
      else {
        expect(request).toEqual({ id, secret, deliveryId: expect.stringMatching(/^[a-f0-9]{64}$/) })
        expect([id, secret]).not.toContain(request.deliveryId)
        expect(JSON.stringify(show.mock.calls)).not.toContain(request.deliveryId)
      }
    }
  )
  it("survives a lost connection on return to the same tab without issuing a new code", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    const tab = Object.assign(new EventTarget(), { hidden: false })
    vi.stubGlobal("document", tab)
    const prompt = vi.fn()
    const address = "terra19g4z52329g4z52329g4z52329g4z52328va4ma"
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({
        id: "a".repeat(64), secret: "b".repeat(64), pin: "001234", expiresAt: Date.now() + 120000,
      }))
      .mockRejectedValueOnce(new TypeError("Network switched"))
      .mockResolvedValueOnce(Response.json({ status: "approved", chainId: "phoenix-1", address }))
    vi.stubGlobal("fetch", post)
    const check = expect(loginWithPhone("phoenix-1", new AbortController().signal, prompt))
      .resolves.toEqual({ address, name: "Burrito Wallet · Read only" })
    await vi.advanceTimersByTimeAsync(100)
    tab.hidden = true
    tab.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(13000)
    expect(post).toHaveBeenCalledTimes(1)
    tab.hidden = false
    tab.dispatchEvent(new Event("visibilitychange"))
    await vi.advanceTimersByTimeAsync(2100)
    await check
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["start", "result", "result"])
  })
  it("stops waiting exactly at expiry, even if the tab is hidden", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: true }))
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({
        id: "a".repeat(64), secret: "b".repeat(64), pin: "001234", expiresAt: Date.now() + 950,
      }))
      .mockResolvedValueOnce(Response.json({ status: "cancelled" }))
    vi.stubGlobal("fetch", post)
    const check = expect(loginWithPhone("columbus-5", new AbortController().signal, vi.fn()))
      .rejects.toThrow(/expired/)
    await vi.advanceTimersByTimeAsync(1000)
    expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["start", "cancel"])
    await check
  })
  it.each([
    { status: 200, state: "declined", error: /declined/, cancel: false },
    { status: 404, state: "missing", error: /expired/, cancel: false },
    { status: 503, state: "unavailable", error: /unavailable/, cancel: true },
    { status: 200, state: "invalid", error: /Invalid wallet response/, cancel: true },
  ])("cleans up only unresolved tickets after a $state result", async ({ status, state, error, cancel }) => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("document", new EventTarget())
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({
        id: "a".repeat(64), secret: "b".repeat(64), pin: "111111", expiresAt: Date.now() + 120000,
      }))
      .mockResolvedValueOnce(Response.json({ status: state, chainId: "columbus-5" }, { status }))
      .mockResolvedValueOnce(Response.json({ status: "cancelled" }))
    vi.stubGlobal("fetch", post)
    const check = expect(loginWithPhone("columbus-5", new AbortController().signal, vi.fn()))
      .rejects.toThrow(error)
    await vi.advanceTimersByTimeAsync(2100)
    await check
    expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(
      cancel ? ["start", "result", "cancel"] : ["start", "result"]
    )
  })
  it("still cancels once when the browser abandons a pending login", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("document", new EventTarget())
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({
        id: "a".repeat(64), secret: "b".repeat(64), pin: "111111", expiresAt: Date.now() + 120000,
      }))
      .mockResolvedValueOnce(Response.json({ status: "cancelled" }))
    vi.stubGlobal("fetch", post)
    const controller = new AbortController()
    const check = expect(loginWithPhone("phoenix-1", controller.signal, vi.fn())).rejects.toThrow("expired")
    await vi.advanceTimersByTimeAsync(100)
    controller.abort()
    await check
    expect(post.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["start", "cancel"])
  })
  it("cannot restore a session or use another wallet as a signer", async () => {
    expect(isKnownWalletConnectorId("burrito-phone")).toBe(false)
    await expect(getOfflineSignerForConnector("burrito-phone")).rejects.toThrow("Read-only")
    await expect(getAminoOfflineSignerForConnector("burrito-phone")).rejects.toThrow("Read-only")
  })
  it("does not expose the browser secret or accept another network's result", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("document", new EventTarget())
    const challenge = { id: "f".repeat(64), secret: "b".repeat(64), pin: "000001", expiresAt: Date.now()+120000 }
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json(challenge))
      .mockResolvedValueOnce(Response.json({status:"approved",chainId:"phoenix-1"}))
      .mockResolvedValueOnce(Response.json({status:"cancelled"}))
    vi.stubGlobal("fetch", post)
    const show = vi.fn()
    const check = expect(loginWithPhone("columbus-5", new AbortController().signal, show)).rejects.toThrow("expired")
    await vi.advanceTimersByTimeAsync(2100)
    await check
    expect(show).toHaveBeenCalledWith({uri:"burrito-wallet://wallet/connect/"+challenge.id, pin:challenge.pin, expiresAt:challenge.expiresAt})
    expect(post.mock.calls[2][0]).toMatch(/\/cancel$/)
  })
})
