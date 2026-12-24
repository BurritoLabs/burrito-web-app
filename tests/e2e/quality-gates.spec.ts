import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { installGovernanceFixtures } from "./fixtures/governance"

const routes = [
  ["/", "Dashboard"],
  ["/wallet", "Wallet"],
  ["/swap", "Swap"],
  ["/market", "Market"],
  ["/launchpad", "Launchpad"],
  ["/history", "History"],
  ["/stake", "Stake"],
  ["/gov", "Governance"],
  ["/nft", "NFT"],
  ["/contract", "Contract"],
  ["/privacy", "Privacy Policy"]
] as const

const themes = ["light", "dark"] as const

const setTheme = async (page: Page, theme: (typeof themes)[number]) => {
  const current = await page.locator("html").getAttribute("data-theme")
  if (current !== theme) {
    await page
      .getByRole("button", {
        name: theme === "dark" ? "Switch to dark theme" : "Switch to light theme"
      })
      .click()
  }
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme)
  // Axe must see settled colors. A paused or replaced animation's `finished`
  // promise may never settle. Recheck the live document within the normal
  // assertion timeout, including transitions started while fonts load.
  await expect.poll(() => page.evaluate(() => {
    const running = document.getAnimations().filter((animation) =>
      animation.timeline === document.timeline &&
      animation.playState === "running" &&
      animation.playbackRate !== 0 &&
      Number.isFinite(animation.effect?.getComputedTiming().endTime)
    )
    return { fonts: document.fonts.status, runningAnimations: running.length }
  }), { message: `Waiting for the ${theme} theme to settle` })
    .toEqual({ fonts: "loaded", runningAnimations: 0 })
}

const expectDialogSurface = async (dialog: Locator, surface: Locator = dialog) => {
  await expect(dialog).toHaveCount(1)
  await expect(dialog).toBeVisible()
  await expect(surface).toHaveCount(1)
  await expect(surface).toBeVisible()
  const metrics = await surface.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const style = window.getComputedStyle(element)
    return {
      background: style.backgroundColor,
      color: style.color,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth
    }
  })
  expect(metrics.background).not.toBe("rgba(0, 0, 0, 0)")
  expect(metrics.color).not.toBe("rgba(0, 0, 0, 0)")
  expect(metrics.left).toBeGreaterThanOrEqual(0)
  expect(metrics.top).toBeGreaterThanOrEqual(0)
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1)
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1)
}

const getVisibleHeaderControls = (page: Page) =>
  page.getByRole("banner").locator("button:visible").evaluateAll((buttons) =>
    buttons.map((button) => {
      const rect = button.getBoundingClientRect()
      return {
        name: button.getAttribute("aria-label") || button.textContent?.trim() || "button",
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom
      }
    })
  )

type HeaderControl = Awaited<ReturnType<typeof getVisibleHeaderControls>>[number]

const overlapArea = (left: HeaderControl, right: HeaderControl) =>
  Math.max(0, Math.min(left.right, right.right) - Math.max(left.left, right.left)) *
  Math.max(0, Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top))

for (const theme of themes) {
  // Each route gets the existing 30-second budget. Eleven navigations plus
  // eleven Axe scans must not compete for a single page's timeout on CI.
  for (const [path, heading] of routes) {
    test(`${theme} ${heading} passes visual and accessibility gates`, async ({
      page
    }, testInfo) => {
      const pageErrors: string[] = []
      page.on("pageerror", (error) => pageErrors.push(error.message))

      if (path === "/gov") await installGovernanceFixtures(page)
      await page.goto(path)
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
      if (path === "/gov") {
        await expect(page.locator('a[href="/proposal/99001"]')).toBeVisible()
      }
      await setTheme(page, theme)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
      expect(overflow, `${theme} ${path} horizontal overflow`).toBeLessThanOrEqual(1)

      const controls = await getVisibleHeaderControls(page)
      for (let leftIndex = 0; leftIndex < controls.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < controls.length; rightIndex += 1) {
          expect(
            overlapArea(controls[leftIndex], controls[rightIndex]),
            `${theme} ${path}: ${controls[leftIndex].name} overlaps ${controls[rightIndex].name}`
          ).toBe(0)
        }
      }

      const accessibility = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        // Decorative text is duplicated by the button's accessible name. Axe's
        // contrast sampler misreads its transformed, partially off-canvas pixels.
        .exclude('[aria-hidden="true"]')
        .analyze()
      const blockingViolations = accessibility.violations.filter(
        (violation) => violation.impact === "critical" || violation.impact === "serious"
      )
      expect(
        blockingViolations,
        `${theme} ${path} accessibility violations: ${blockingViolations
          .map((violation) => violation.id)
          .join(", ")}`
      ).toEqual([])

      if (["/", "/stake", "/gov", "/launchpad"].includes(path)) {
        await testInfo.attach(
          `${testInfo.project.name}-${theme}-${heading.toLowerCase().replaceAll(" ", "-")}`,
          {
            body: await page.screenshot({ animations: "disabled", fullPage: false }),
            contentType: "image/png"
          }
        )
      }
      expect(pageErrors).toEqual([])
    })
  }

  test(`${theme} theme keeps public dialogs readable and inside the viewport`, async ({
    page
  }) => {
    await page.goto("/")
    await setTheme(page, theme)
    await page.getByRole("button", { name: "Connect", exact: true }).click()
    const connectDialog = page.getByRole("dialog", { name: "Connect wallet", exact: true })
    await expectDialogSurface(connectDialog)
    await connectDialog.getByRole("button", { name: "Close", exact: true }).click()

    await page.goto("/swap")
    await setTheme(page, theme)
    await page.locator("main button").filter({ hasText: /LUNC|LUNA/ }).first().click()
    const tokenPickerHeading = page.getByRole("heading", { name: "Select token", exact: true })
    const tokenPickerDialog = page.getByRole("dialog").filter({ has: tokenPickerHeading })
    // The token picker's dialog role is on its backdrop, unlike Connect's painted card.
    const tokenPickerSurface = tokenPickerDialog.locator(":scope > div").filter({
      has: tokenPickerHeading
    })
    await expect(tokenPickerHeading).toBeVisible()
    await expectDialogSurface(tokenPickerDialog, tokenPickerSurface)
    await tokenPickerDialog.getByRole("button", { name: "Close", exact: true }).click()
  })

  test(`${theme} Market sort options remain clickable above wrapped DEX filters`, async ({ page }, testInfo) => {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url())
      if (url.hostname !== "127.0.0.1" || /^\/(burrito-api|coingecko|keybase|__registry-test)(\/|$)/.test(url.pathname)) {
        return route.abort("blockedbyclient")
      }
      return route.continue()
    })
    await page.goto("/market")
    await expect(page.getByRole("heading", { name: "Market", exact: true })).toBeVisible()
    await setTheme(page, theme)
    await page.getByRole("button", { name: "Liquidity", exact: true }).click()
    const menu = page.getByRole("listbox", { name: "Sort market pools" })
    await expect(menu).toBeVisible()
    await testInfo.attach(`${theme}-market-sort-open`, {
      body: await page.screenshot({ animations: "disabled" }), contentType: "image/png"
    })
    const hitTargets = await menu.getByRole("option").evaluateAll((options) => options.map((option) => {
      const rect = option.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return { option: option.textContent?.trim(), clickable: hit !== null && option.contains(hit) }
    }))
    expect(hitTargets).toHaveLength(4)
    expect(hitTargets.filter((target) => !target.clickable)).toEqual([])
    await menu.getByRole("option", { name: "Market Cap", exact: true }).click()
    await expect(menu).toBeHidden()
    await expect(page.getByRole("button", { name: "Market Cap", exact: true })).toBeVisible()
    const more = page.getByRole("button", { name: /^More\s*\d/ })
    await more.click()
    await page.getByRole("option", { name: /^White Whale\s*\d/ }).click()
    await expect(page.getByRole("button", { name: /^White Whale\s*\d/ })).toHaveAttribute("aria-pressed", "true")
  })
}

test("market cards keep a loaded local fallback under remote asset logos", async ({
  page
}) => {
  // Hold remote logos in flight: a real DNS failure can promote the local
  // fallback to the primary image between two independent DOM reads.
  const hold = Promise.withResolvers<void>()
  let remoteRequests = 0
  await page.route("**/*", async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname === "127.0.0.1" && !/^\/(burrito-api|coingecko|keybase|__registry-test|market\/index)/.test(url.pathname)) {
      return route.continue()
    }
    const token = "terra1dut9t6cglr2ns2gherm7dtwk3u05xtz0gqan8a7j0ehtkqkdefws7g20e4"
    if (url.pathname.endsWith("/market/index")) return route.fulfill({ json: {
      chainId: "columbus-5", pairs: [{
        pair: "terra1m6ywlgn6wrjuagcmmezzz2a029gtldhey5k552", dexId: "astroport", type: "xyk",
        poolAssets: [{ id: "cw20:" + token, amount: "1000000000" }, { id: "native:uluna", amount: "80000000000" }],
        assets: [token, "uluna"]
      }]
    } })
    if (url.pathname.endsWith("/cw20/tokens.json")) return route.fulfill({ json: {
      classic: { [token]: { token, symbol: "LOGO", name: "Test logo", decimals: 6, icon: "https://icons.invalid/test.png" } }
    } })
    if (url.hostname === "icons.invalid" && request.resourceType() === "image") {
      remoteRequests++
      await hold.promise
      return route.abort()
    }
    return route.fulfill({ json: {} })
  })
  try {
    await page.goto("/market", { waitUntil: "domcontentloaded" })
    await expect(page.getByRole("heading", { name: "Market" })).toBeVisible()
    await expect.poll(() => remoteRequests).toBeGreaterThan(0)
    const fallbacks = page.locator('main article img[alt=""]')
    await expect(fallbacks.first()).toBeVisible()
    await expect.poll(() => fallbacks.evaluateAll(images => images.length > 0 &&
      images.every(image => image instanceof HTMLImageElement && image.complete &&
        image.naturalWidth > 0 && image.getAttribute("src")?.startsWith("/system/")) &&
      images.some(image => image.nextElementSibling?.matches('img[src^="https://"]'))
    )).toBe(true)
  } finally {
    hold.resolve()
  }
})

test("mobile wallet runtime stays deferred until the connect flow begins", async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"), "Mobile interaction only")
  await page.goto("/")

  const walletRuntimeResources = () =>
    page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => /WalletRuntimeProvider/i.test(name))
    )

  expect(await walletRuntimeResources()).toEqual([])
  await page.getByRole("button", { name: "Connect", exact: true }).click()
  await expect(page.getByRole("button", { name: /Keplr Mobile/ })).toBeEnabled()
  await expect.poll(walletRuntimeResources).not.toEqual([])
})
