import { expect, test } from "@playwright/test"

test("Swap only resolves selected contracts and does not guess missing units", async ({ page }) => {
  const hash = "A".repeat(64)
  const denom = "ibc/" + hash
  const contract = "terra1dut9t6cglr2ns2gherm7dtwk3u05xtz0gqan8a7j0ehtkqkdefws7g20e4"
  const traced = new Set<string>()
  const checked = new Set<string>()
  const bank = new Set<string>()
  await page.route("**/*", async route => {
    const { hostname, pathname } = new URL(route.request().url())
    if (hostname === "127.0.0.1" && !pathname.startsWith("/__registry-test")) return route.continue()
    if (pathname.includes("/ibc/apps/transfer/")) traced.add(pathname.split("/").at(-1)!)
    if (pathname.includes("/denoms_metadata/") && !pathname.includes("ibc%2F")) {
      const base = pathname.split("/").at(-1)!
      bank.add(base)
      if (base === "unew") return route.fulfill({ json: {
        metadata: { base, display: "NEW", denom_units: [{ denom: base, exponent: 0 }, { denom: "NEW", exponent: 8 }] }
      } })
    }
    if (pathname.includes("/smart/")) {
      const address = pathname.split("/contract/")[1].split("/")[0]
      checked.add(address)
      if (address === contract) return route.fulfill({ json: {
        data: { name: "Eight", symbol: "EIGHT", decimals: 8 }
      } })
    }
    return route.fulfill({ status: 404, json: {} })
  })
  const swap = (id: string) => page.goto(`/swap?from=${encodeURIComponent(id)}&to=native%3Auluna`)
  await swap("native:" + denom)
  await expect.poll(() => [...traced]).toEqual([hash])
  await expect(page.getByRole("button", { name: "Max", exact: true })).toBeDisabled()
  await page.getByPlaceholder("0.00").fill("1")
  await expect(page.getByText(/Token units not verified/)).toBeVisible()
  expect([...checked]).toEqual([])
  const release = Promise.withResolvers<void>()
  const lateMetadata = page.waitForResponse(response =>
    response.url().endsWith("/finder/account-assets") && response.ok()
  )
  let waiting = false
  await page.route("**/finder/account-assets", async route => {
    waiting = true
    await release.promise
    await route.fulfill({ json: { cw20: [{ contract, status: "ok", metadata: { symbol: "EIGHT", decimals: 6 } }] } })
  })
  try {
    await swap("cw20:" + contract)
    await expect.poll(() => waiting).toBe(true)
    await expect.poll(() => [...checked]).toEqual([contract])
    await expect(page.getByRole("button", { name: "Max", exact: true })).toBeEnabled()
  } finally {
    release.resolve()
  }
  await (await lateMetadata).finished()
  await page.getByPlaceholder("0.00").fill("0.00000001")
  await expect(page.getByPlaceholder("0.00")).toHaveAttribute("aria-invalid", "false")
  await expect(page.getByText(/Token units not verified/)).toHaveCount(0)
  expect([...traced]).toEqual([hash])
  expect([...bank]).toEqual([])
  await swap("native:unew")
  await expect.poll(() => [...bank]).toEqual(["unew"])
  await expect(page.getByRole("button", { name: "Max", exact: true })).toBeEnabled()
  await page.getByPlaceholder("0.00").fill("1.000000001")
  await expect(page.getByText(/at most 8 decimal places/)).toBeVisible()
})
