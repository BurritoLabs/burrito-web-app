import { expect, test } from "@playwright/test"

test("Classic snapshot stays searchable and opens a chart while the live index stalls", async ({ page }) => {
  const pair = "terra1m6ywlgn6wrjuagcmmezzz2a029gtldhey5k552"
  const hold = Promise.withResolvers<void>()
  let indexPending = false
  let requestedChart = false
  await page.route("**/*", async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith("/market/index")) {
      indexPending = true
      await hold.promise
      return route.fulfill({ json: {} })
    }
    if (url.pathname.endsWith("/market/candles")) requestedChart = true
    if (url.hostname === "127.0.0.1" && route.request().method() === "GET" &&
      !/^\/(burrito-api|coingecko|keybase|__registry-test)/.test(url.pathname)) return route.continue()
    return route.fulfill({ json: {} })
  })
  try {
    await page.goto("/market", { waitUntil: "domcontentloaded" })
    await expect(page.getByText(/Some pools use a saved snapshot/)).toBeVisible()
    const rows = page.locator('a[href*="/market/pair/"]')
    const count = await rows.count()
    expect(count).toBeGreaterThan(0)
    await page.getByRole("button", { name: "Load more", exact: true }).click()
    await expect.poll(() => rows.count()).toBeGreaterThan(count)
    await page.getByPlaceholder("Search pools / tokens / contracts").fill(pair)
    await expect(rows).toHaveCount(1)
    await rows.first().click()
    await expect(page.getByText(/Saved pool snapshot/)).toBeVisible()
    expect(indexPending).toBe(true)
    await expect.poll(() => requestedChart).toBe(true)
    await expect(page.locator("vite-error-overlay")).toHaveCount(0)
  } finally {
    hold.resolve()
  }
})

test("one index summary carries reversed volume into the real chart without per-card requests", async ({ page }, testInfo) => {
  const pair = "terra1m6ywlgn6wrjuagcmmezzz2a029gtldhey5k552"
  const chartReads: string[] = []
  let priceReads = 0
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith("/finder/prices")) {
      priceReads++
      return route.fulfill({ status: 503, json: { error: "prices_unavailable" } })
    }
    if (url.pathname.endsWith("/market/index")) return route.fulfill({ json: {
      chainId: "columbus-5", pairs: [{ pair, dexId: "astroport", type: "xyk",
        poolAssets: [{ id: "native:uusd", amount: "1000000000" }, { id: "native:uluna", amount: "80000000000" }],
        assets: ["uusd", "uluna"],
        observedVolume: { base: "uusd", quote: "uluna", asOf: Date.now(), amounts: { "24h": 1200, "7d": 3250 } }
      }]
    } })
    if (url.pathname.endsWith("/market/candles")) {
      const interval = url.searchParams.get("interval")
      chartReads.push(interval ?? "")
      const bucket = interval === "2h" ? 7200 : 1800
      const latest = Math.floor(Date.now() / (bucket * 1000)) * bucket
      return route.fulfill({ json: {
        status: "ok", pair, chain: "columbus-5", interval, base: "uusd", quote: "uluna",
        baseDecimals: 6, quoteDecimals: 6,
        candles: [0, 2].map((gap, i) => ({ time: latest - gap * bucket, tradeCount: 1,
          open: 80, high: 81, low: 79, close: 80, volume: i ? (interval === "2h" ? 3050 : 1000) : 200 }))
      } })
    }
    if (url.hostname === "127.0.0.1" && route.request().method() === "GET" &&
      !/^\/(burrito-api|coingecko|keybase|__registry-test)/.test(url.pathname)) return route.continue()
    return route.fulfill({ json: {} })
  })
  await page.goto("/market", { waitUntil: "domcontentloaded" })
  await page.getByRole("button", { name: "Liquidity", exact: true }).click()
  await page.getByRole("option", { name: "Volume", exact: true }).click()
  const card = page.locator(`a[href*="${pair}"]`).first()
  await expect(card).toContainText("24h Observed vol")
  expect(chartReads).toEqual([])
  await card.click()
  await expect(page).toHaveURL(new RegExp("/market/pair/.*" + pair))
  await expect(page).toHaveTitle(/Burrito/)
  const panel = page.getByRole("region", { name: "Price chart" })
  await expect(panel.locator("canvas").first()).toBeVisible()
  const stats = page.locator('dl[aria-label="Market statistics"]')
  await expect(stats).toContainText("1.2K LUNC")
  await expect(panel).toContainText("Volume 200 LUNC")
  for (const [label, amount] of [["7d", "3.25K"], ["24h", "1.2K"]]) {
    await panel.getByRole("button", { name: label, exact: true }).click()
    await expect(stats).toContainText(`${amount} LUNC`)
    await expect(panel).toContainText("Volume 200 LUNC")
  }
  expect(chartReads).toEqual(["30m", "2h"])
  await panel.screenshot({ path: testInfo.outputPath("market-observed-bars.png") })
  expect(await stats.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(page.getByText(/Price estimates are unavailable/).first()).toBeVisible()
  expect(priceReads).toBe(1)
  await page.goBack()
  await expect(page.getByPlaceholder("Search pools / tokens / contracts")).toBeVisible()
  await expect(page.locator("vite-error-overlay")).toHaveCount(0)
  expect(errors).toEqual([])
})

test("fresh indexed USD volume wins over an older pool total on the card and detail", async ({ page }) => {
  const pair = "terra1m6ywlgn6wrjuagcmmezzz2a029gtldhey5k552"
  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith("/finder/prices")) return route.fulfill({ json: { lunc: { usd: 2 }, ustc: { usd: 1 } } })
    if (url.pathname.endsWith("/market/index")) return route.fulfill({ json: {
      chainId: "columbus-5", pairs: [{ pair, dexId: "astroport", type: "xyk",
        poolAssets: [{ id: "native:uusd", amount: "1000000000" }, { id: "native:uluna", amount: "80000000000" }],
        assets: ["uusd", "uluna"], volumes: { "24h": { "uusd|uluna": 111 } },
        observedVolume: { base: "uusd", quote: "uluna", asOf: Date.now(), amounts: { "24h": 320 } }
      }]
    } })
    if (url.hostname === "127.0.0.1" && route.request().method() === "GET" &&
      !/^\/(burrito-api|coingecko|keybase|__registry-test)/.test(url.pathname)) return route.continue()
    return route.fulfill({ json: {} })
  })
  await page.goto("/market", { waitUntil: "domcontentloaded" })
  await page.getByRole("button", { name: "Liquidity", exact: true }).click()
  await page.getByRole("option", { name: "Volume", exact: true }).click()
  const card = page.locator(`a[href*="${pair}"]`).first()
  await expect(card).toContainText("$640")
  await card.click()
  const stats = page.locator('dl[aria-label="Market statistics"]')
  await expect(stats).toContainText("24h Observed vol")
  await expect(stats).toContainText("$640")
  await expect(stats).not.toContainText("$222")
})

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
