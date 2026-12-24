import { expect, test } from "@playwright/test"

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!)
  if (origin.hostname !== "127.0.0.1") throw new Error("Local session fixture only")
  await page.routeWebSocket(/.*/, socket => socket.close())
  await page.route("**/*", async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin.origin || route.request().method() !== "GET" ||
      /^\/(burrito-api|keybase|coingecko)(\/|$)/.test(url.pathname)) return route.abort()
    if (url.pathname === "/src/main.tsx") return route.fulfill({
      contentType: "text/javascript", body: 'import "/tests/e2e/fixtures/keplr-session.tsx"'
    })
    return route.continue()
  })
  await page.goto("/privacy")
  await expect(page).toHaveTitle("Keplr session fixture")
  await expect(page.getByText("terra1syntheticowner")).toBeVisible()
})

test("a restored session prepares without another enable or pairing", async ({ page }) => {
  await page.getByText("Prepare").click()
  await expect(page.locator("output")).toHaveText("true/0/0")
})

test("a different cached signer cannot silently replace the live account", async ({ page }) => {
  await page.getByText("Replace cached signer").click()
  await page.getByText("Prepare").click()
  await expect(page.locator("output")).toHaveText("false/0/0")
  await expect(page.getByText("terra1different")).toHaveCount(0)
})

test("foreground changes and revocation update only the active mobile session", async ({ page }) => {
  await page.getByText("Remove other pairing").click()
  await expect(page.getByText("terra1syntheticowner")).toBeVisible()
  await page.getByText("Change account").click()
  await expect(page.getByText("terra1second")).toBeVisible()
  await page.getByText("Revoke").click()
  await expect(page.getByText("Disconnected")).toBeVisible()
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"))
    window.dispatchEvent(new Event("focus"))
  })
  await expect(page.getByText("Disconnected")).toBeVisible()
})
