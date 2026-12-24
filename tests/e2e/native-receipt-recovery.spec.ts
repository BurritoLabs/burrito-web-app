import { expect, test, type BrowserContext, type Page } from "@playwright/test"

const nativeKey = "burrito:native-unresolved-tx:v1"
const hash = "AB".repeat(32)
const saved = (page: Page) => page.evaluate(key => localStorage.getItem(key), nativeKey)
const unknown = (page: Page) => page.getByRole("dialog", { name: "Confirmation unknown" })

async function fixture(context: BrowserContext, baseURL?: string, native = true) {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Local fixture only")
  const probe = { reads: [] as string[], unexpected: [] as string[], code: undefined as number | undefined }
  await context.exposeFunction("unexpectedWalletCall", () => { probe.unexpected.push("wallet call") })
  if (native) await context.addInitScript(() => {
    const notify = () => Reflect.get(window, "unexpectedWalletCall")()
    Object.assign(window, {
      BurritoNative: { version: 1, request: notify },
      ReactNativeWebView: { postMessage: notify }
    })
  })
  await context.route("**/*", route => {
    const req = route.request(), url = new URL(req.url())
    if (req.method() !== "GET") {
      probe.unexpected.push(req.method())
      return route.abort()
    }
    if (req.resourceType() === "stylesheet" && url.hostname === "fonts.googleapis.com") {
      return route.fulfill({ contentType: "text/css", body: "" })
    }
    if (url.origin === baseURL) {
      if (url.pathname === "/src/main.tsx") return route.fulfill({
        contentType: "text/javascript", body: 'import "/tests/e2e/fixtures/receipt-flow.tsx"'
      })
      if (!/^\/(coingecko|keybase|burrito-api)(\/|$)/.test(url.pathname)) return route.continue()
    }
    if (url.pathname === "/cosmos/tx/v1beta1/txs/" + hash) {
      probe.reads.push(url.hostname)
      return route.fulfill({ json: probe.code === undefined ? {} :
        { tx_response: { txhash: hash, height: "124", code: probe.code } } })
    }
    return route.fulfill({ json: {} })
  })
  return probe
}

for (const resume of ["online", "pageshow", "visibility"] as const) {
  test("browser recovers the original receipt after " + resume + " without another approval", async ({ page, context, baseURL }, info) => {
    const probe = await fixture(context, baseURL, false)
    page.on("pageerror", error => probe.unexpected.push(error.message))
    page.on("console", msg => { if (["warning", "error"].includes(msg.type())) probe.unexpected.push(msg.text()) })
    await page.clock.install()
    await page.goto("/")
    await expect(page).toHaveTitle(/Burrito/)
    await page.getByRole("button", { name: "Simulate repeated taps" }).click()
    await expect(unknown(page)).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    })
    await page.clock.fastForward(45_000)
    // Establish a completed, still unresolved lookup after the original
    // retry window. Neither the network nor the app may resend anything.
    await unknown(page).getByRole("button", { name: "Check chain receipt" }).click()
    await expect(unknown(page)).toContainText("No confirmed receipt yet.")
    const before = probe.reads.length
    await expect(page.getByLabel("Balance reads")).toHaveText("1/1")
    if (resume !== "visibility") probe.code = 0
    await page.evaluate(reason => {
      Reflect.deleteProperty(document, "visibilityState")
      if (reason === "online") window.dispatchEvent(new Event("online"))
      else if (reason === "pageshow") window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
      else document.dispatchEvent(new Event("visibilitychange"))
    }, resume)
    if (resume === "visibility") {
      // The indexer still had no result on foreground. A bounded retry must
      // run even though the old tab was hidden for the entire first window.
      await expect.poll(() => probe.reads.length).toBe(before + 2)
      probe.code = 0
      await page.clock.fastForward(11_000)
    }
    await expect(page.getByRole("dialog", { name: "Transaction confirmed" })).toBeVisible({ timeout: 3000 })
    await expect(page.getByLabel("Balance reads")).toHaveText("2/2")
    await expect(page.getByLabel("Accepted intents")).toHaveText("1")
    await expect(page.locator("vite-error-overlay")).toHaveCount(0)
    expect(await saved(page)).toBeNull()
    expect(probe.unexpected).toEqual([])
    if (resume === "online") await page.screenshot({ path: info.outputPath("reconnected-receipt.png") })
  })
}

test("a fresh WebView restores a public hash, blocks repeated taps and clears only on confirmation", async ({ page, context, baseURL }, info) => {
  const probe = await fixture(context, baseURL)
  await page.goto("/")
  await page.getByRole("button", { name: "Simulate repeated taps" }).click()
  await expect(unknown(page)).toBeVisible()
  await expect(page.getByLabel("Accepted intents")).toHaveText("1")
  const raw = await saved(page)
  expect(JSON.parse(raw!)).toStrictEqual({ chainKey: "luna", hash, startedAt: expect.any(Number) })
  await page.close()

  const replacement = await context.newPage()
  replacement.on("pageerror", err => probe.unexpected.push(err.message))
  replacement.on("console", msg => { if (msg.type() === "error") probe.unexpected.push(msg.text()) })
  await replacement.goto("/")
  await expect(replacement).toHaveTitle(/Burrito/)
  await expect(unknown(replacement)).toBeVisible()
  await expect(replacement.locator("vite-error-overlay")).toHaveCount(0)
  await replacement.screenshot({ path: info.outputPath("recovered-receipt.png") })
  await unknown(replacement).getByRole("button", { name: "Close for now" }).click()
  expect(await saved(replacement)).toBe(raw)
  await replacement.getByRole("button", { name: "Simulate repeated taps" }).click()
  await expect(unknown(replacement)).toBeVisible()
  await expect(replacement.getByLabel("Accepted intents")).toHaveText("0")
  probe.code = 0
  await unknown(replacement).getByRole("button", { name: "Check chain receipt" }).click()
  await expect(replacement.getByRole("dialog", { name: "Transaction confirmed" })).toBeVisible()
  expect(await saved(replacement)).toBeNull()
  expect(probe.reads.length).toBeGreaterThan(0)
  expect(probe.reads.every(host => ["terra-lcd.publicnode.com", "terra-rest.publicnode.com"].includes(host))).toBe(true)
  expect(probe.unexpected).toEqual([])
})

for (const result of ["failure", "independent review"] as const) {
  test("restores the original chain, not the selected chain, and clears on " + result, async ({ page, context, baseURL }) => {
    const probe = await fixture(context, baseURL)
    // Fixture selects Terra, but a previous WebView had submitted on Classic.
    await page.addInitScript(({ key, hash }) => localStorage.setItem(key,
      JSON.stringify({ chainKey: "lunc", startedAt: Date.now(), hash })), { key: nativeKey, hash })
    await page.goto("/")
    const dialog = unknown(page)
    await expect(dialog.getByRole("link")).toHaveAttribute("href", "https://finder.burrito.money/classic/tx/" + hash)
    await expect.poll(() => probe.reads.length).toBeGreaterThanOrEqual(2)
    if (result === "failure") {
      probe.code = 11
      await dialog.getByRole("button", { name: "Check chain receipt" }).click()
      await expect(page.getByRole("dialog", { name: "Transaction failed" })).toContainText("code 11")
    } else {
      await dialog.getByRole("checkbox").check()
      await dialog.getByRole("button", { name: "Clear reminder without sending" }).click()
      await expect(dialog).toBeHidden()
    }
    expect(await saved(page)).toBeNull()
    await expect(page.getByLabel("Accepted intents")).toHaveText("0")
    expect(probe.reads.every(host => ["terra-classic-lcd.publicnode.com", "lcd.terra-classic.hexxagon.io"].includes(host))).toBe(true)
    expect(probe.unexpected).toEqual([])
  })
}

test("a late journal entry blocks submission and a delayed lookup cannot finish the next attempt", async ({ page, context, baseURL }) => {
  const probe = await fixture(context, baseURL)
  const classic = "https://terra-classic-lcd.publicnode.com/cosmos/tx/v1beta1/txs/" + hash
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  await page.route(classic, async route => {
    await waiting
    await route.fulfill({ json: { tx_response: { txhash: hash, height: "125", code: 0 } } })
  })
  await page.goto("/")
  const submit = page.getByRole("button", { name: "Simulate repeated taps" })
  await expect(submit).toBeVisible()
  await page.evaluate(({ key, hash }) => localStorage.setItem(key,
    JSON.stringify({ chainKey: "lunc", startedAt: Date.now() - 1000, hash })), { key: nativeKey, hash })
  const request = page.waitForRequest(classic)
  await submit.click()
  await request
  await expect(page.getByLabel("Accepted intents")).toHaveText("0")
  const dialog = unknown(page)
  await dialog.getByRole("checkbox").check()
  await dialog.getByRole("button", { name: "Clear reminder without sending" }).click()
  await submit.click()
  await expect(page.getByLabel("Accepted intents")).toHaveText("1")
  await expect(dialog.getByRole("link", { name: /^ABABAB/ })).toHaveAttribute("href", "https://finder.burrito.money/mainnet/tx/" + hash)
  const next = await saved(page)
  expect(JSON.parse(next!)).toStrictEqual({ chainKey: "luna", startedAt: expect.any(Number), hash })
  const response = page.waitForResponse(classic)
  release()
  await (await response).finished()
  await dialog.getByRole("button", { name: "Check chain receipt" }).click()
  await expect(dialog).toContainText("No confirmed receipt yet.")
  expect(await saved(page)).toBe(next)
  expect(probe.unexpected).toEqual([])
})
