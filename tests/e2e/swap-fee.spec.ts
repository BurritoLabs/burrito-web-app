import { expect, test } from "@playwright/test"

for (const mode of ["browser", "legacy", "current"] as const) {
  test(`Swap · ${mode} displays the inclusive rate before signing`, async ({ page, isMobile }) => {
    const errors: string[] = []
    const offers: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.route("**/*", route => {
      const url = new URL(route.request().url())
      if (url.pathname.includes("/smart/")) {
        const payload = decodeURIComponent(url.pathname.split("/smart/")[1])
        const query = JSON.parse(Buffer.from(payload, "base64").toString())
        if (query.pair) return route.fulfill({ json: {
          data: { contract_addr: "terra1qvpsxqcrqvpsxqcrqvpsxqcrqvpsxqcryru6wt" }
        } })
        const offer = query.simulation?.offer_asset?.amount ?? query.simulate_swap?.offer_amount
        if (offer) {
          offers.push(offer)
          return route.fulfill({ json: { data: { return_amount: "9950000" } } })
        }
      }
      if (url.hostname === "127.0.0.1" && !url.pathname.startsWith("/__registry-test")) return route.continue()
      return route.fulfill({ json: {} })
    })
    if (mode !== "browser") {
      await page.addInitScript(current => {
        Object.defineProperty(window, "BurritoNative", { value: Object.freeze({
          version: 1,
          ...(current ? { swapFeeBps: 50 } : {}),
          request: async () => { throw new Error("No wallet access in a preview") }
        }) })
      }, mode === "current")
    }
    await page.goto("/swap?from=native%3Auluna&to=native%3Auusd")
    const amount = page.getByPlaceholder("0.00", { exact: true })
    const fee = page.getByTestId("swap-fee")
    const rate = mode === "legacy" ? "0.20%" : "0.50%"
    const cost = mode === "legacy" ? "2" : "5"
    await expect(fee).toContainText(rate)
    await amount.fill("1000")
    await expect(fee).toContainText(`${rate} · ${cost} LUNC included`)
    await expect(page.getByText("Insufficient LUNC balance.")).toHaveCount(0)
    const offer = mode === "legacy" ? "998" : "995"
    await page.getByText(/Show details/).first().click()
    expect([...new Set(offers)]).toEqual([offer + "000000"])
    await expect(page.getByText(offer + " LUNC", { exact: true })).toBeVisible()
    if (mode === "browser") {
      // Mobile already offers Keplr directly. Keep that shortcut untouched:
      // use the header's wallet chooser so the test never launches another app.
      if (isMobile) {
        await expect(page.getByRole("button", { name: "Connect Keplr Mobile" })).toBeVisible()
      }
      await page.getByRole("button", { name: isMobile ? "Connect" : "Connect wallet", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "Connect wallet" })
      await expect(dialog).toBeVisible()
      await dialog.getByRole("button", { name: "Close", exact: true }).click()
      await expect(amount).toHaveValue("1000")
    }
    await page.getByRole("button", { name: "1.0%", exact: true }).click()
    await expect(fee).toContainText(`${rate} · ${cost} LUNC included`)
    await amount.fill("0.0002")
    await expect(fee).toContainText(mode === "legacy" ? "· 0 LUNC" : "· 0.000001 LUNC")
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    const terms = fee.getByRole("link", { name: "Terms of Use" })
    await expect(terms).toHaveAttribute("href", "/terms#swap-fees")
    if (mode === "browser") {
      const [tab] = await Promise.all([page.waitForEvent("popup"), terms.click()])
      await expect(tab.getByRole("heading", { name: "How the swap fee works" })).toBeVisible()
      await tab.close()
      await expect(amount).toHaveValue("0.0002")
    }
    expect(errors).toEqual([])
  })
}
