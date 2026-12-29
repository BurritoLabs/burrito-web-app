import React, { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getRouteMetadata } from "../src/app/metadata/routeMetadataConfig"
import Terms from "../src/pages/Terms"

const renderTerms = () =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/terms"] }, createElement(Terms)))

const termsText = () => renderTerms().replace(/<[^>]+>/g, "").replace(/\s+/g, " ")

describe("Burrito Wallet and Web Swap terms", () => {
  beforeEach(() => vi.stubGlobal("React", React))
  afterEach(() => vi.unstubAllGlobals())

  it("renders without a wallet provider, with public metadata and contact links", () => {
    const html = renderTerms()
    expect(getRouteMetadata("/terms/")).toMatchObject({
      title: "Terms of Use | Burrito",
      canonicalPath: "/terms"
    })
    expect(html).toMatch(/<h1[^>]*>Terms of Use<\/h1>/)
    expect(html).toContain('href="/privacy"')
    expect(html).toContain('href="mailto:hello@burritolabs.ca"')
  })

  it("distinguishes the two rates, input deduction, rounding and distribution", () => {
    const text = termsText()
    expect(text).toContain("0.5% of your input amount")
    expect(text).toContain("0.2%. Only one rate applies per swap")
    expect(text).toContain("the fee is 5 LUNC and 995 LUNC goes toward the swap")
    expect(text).toContain("rounds down")
    expect(text).toContain("85% of the fee")
    expect(text).toContain("CW20 tokens")
    expect(text).toContain("Request a new quote")
  })

  it("distinguishes transaction risk from platform fees and preserves statutory rights", () => {
    const text = termsText()
    expect(text).toContain("Network fees and applicable chain taxes")
    expect(text).toContain("Slippage")
    expect(text).toContain("Third-party liquidity pools")
    expect(text).toContain("check History")
    expect(text).toContain("cannot be waived")
    expect(text).not.toMatch(/you're deemed to have accepted|effective date/i)
  })
})
