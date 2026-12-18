import { expect, test } from "@playwright/test"

test("chart code starts before market history is available", async ({ page }) => {
  await page.route(/\/market\/(index|candles|history|pools|pairs|trades)([./?]|$)/, route => route.fulfill({ json: {} }))
  const requested = page.waitForRequest(/lightweight-charts.*\.js/, { timeout: 15000 })
  await page.goto("/market/pair/astroport/terra1m6ywlgn6wrjuagcmmezzz2a029gtldhey5k552")
  await requested
  await expect(page.locator("vite-error-overlay")).toHaveCount(0)
})

test("refreshes do not defer icon fallback or fetch distant logos", async ({ page }) => {
  const requests: string[] = []
  await page.clock.install()
  await page.route(/\/src\/main\.tsx(?:\?|$)/, route => route.fulfill({
    contentType: "text/javascript", body: 'import "/tests/e2e/fixtures/market-icon.tsx";'
  }))
  let release!: () => void
  const stalled = new Promise<void>(resolve => { release = resolve })
  await page.route("https://fixture.invalid/**", async route => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (path === "/slow") await stalled
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>' })
  })
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" })
    await expect.poll(() => requests).toEqual(["/slow"])
    await page.clock.fastForward(3000)
    await page.getByRole("button", { name: "Refresh 0" }).click()
    await page.clock.fastForward(1700)
    await expect.poll(() => requests).toEqual(["/slow", "/fallback"])
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.getByRole("img", { name: "LATER" })).toBeVisible()
    await expect.poll(() => requests).toEqual(["/slow", "/fallback", "/later"])
  } finally {
    release()
  }
})
