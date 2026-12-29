import React, { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import Privacy from "../src/pages/Privacy"

const policyText = () =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/privacy"] }, createElement(Privacy)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")

describe("Burrito Wallet privacy disclosures", () => {
  beforeEach(() => vi.stubGlobal("React", React))
  afterEach(() => vi.unstubAllGlobals())

  it("distinguishes pending wallet records from optional web diagnostics", () => {
    const text = policyText()
    expect(text).toContain("public address and up to 100 unresolved transaction records per wallet")
    expect(text).toContain("but not the signature, signed transaction or memo")
    expect(text).toContain("can remain for more than 24 hours")
    expect(text).toContain("Remove or replace wallet")
    expect(text).toContain("Remove from this device")
    expect(text).not.toMatch(/one extra record|no signature or wallet address|up to 24 hours/)
    expect(text).toContain("Clearing local diagnostics does not clear this transaction list")
    expect(text).toContain("up to 50 recent transaction diagnostic records")
    expect(text).toContain("Optional diagnostic reporting is off by default")
  })

  it("separates read-only browser login from an embedded transaction approval", () => {
    const text = policyText()
    expect(text).toContain("scanner does not upload camera images")
    expect(text).toContain("request ID, six-digit pairing code, public wallet address, public key and a one-time login signature")
    expect(text).toContain("address and network for read-only access")
    expect(text).toContain("login does not authorize spending")
    expect(text).toContain("after a separate transaction approval, signed transaction data to broadcast")
  })

  it("explains fee estimation before signing and retains extension disclosures", () => {
    const text = policyText()
    expect(text).toContain("iOS wallet can send an unsigned simulation to a node")
    expect(text).toContain("recipient, amount, memo and proposed actions")
    expect(text).toContain("Cancelling before signing does not recall a simulation already sent")
    expect(text).toContain("The extension stores encrypted wallet vaults")
  })
})
