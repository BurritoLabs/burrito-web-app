import { expect, test } from "@playwright/test"

for (const mobile of [true, false]) {
  test(`Burrito phone login: ${
    mobile ? "iPhone app handoff" : "desktop scan"
  } and cancellation`, async ({ page, baseURL }) => {
    if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
      throw new Error("Local test only")
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.addInitScript((isPhone) => {
      Object.defineProperty(navigator, "userAgent", {
        value: isPhone ? "iPhone" : "Desktop",
      })
      Object.defineProperty(navigator, "platform", {
        value: isPhone ? "iPhone" : "Desktop",
      })
    }, mobile)
    const id = "a".repeat(64)
    const secret = "b".repeat(64)
    const cancel: string[] = []
    await page.route(/^https?:\/\//, async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (
        url.origin === "https://api.burrito.money" &&
        url.pathname.startsWith("/v1/wallet/pair/")
      ) {
        const op = url.pathname.split("/").pop()
        if (op === "cancel") cancel.push(req.postDataJSON().id)
        return route.fulfill({
          json:
            op === "start"
              ? { id, secret, pin: "001234", expiresAt: Date.now() + 120000 }
              : {
                  status: "pending",
                  chainId: req.postDataJSON().chainId ?? "columbus-5",
                },
        })
      }
      if (
        url.origin !== baseURL ||
        !["document", "script", "stylesheet", "image", "font"].includes(
          req.resourceType()
        )
      )
        return route.abort("internetdisconnected")
      await route.continue()
    })
    await page.routeWebSocket(/.*/, (socket) => socket.close())
    await page.goto("/privacy")
    const brand = page.locator(".bui-brand-lockup:visible").first()
    await expect(brand).toBeVisible()
    await expect(brand.locator(".bui-brand-mark")).toHaveCSS("width", "24px")
    await expect(brand.locator(".bui-brand-wordmark")).toHaveCSS("letter-spacing", "-1px")
    expect(await page.evaluate(async () =>
      (await document.fonts.load('650 20px "Burrito Brand"', "Burrito")).length
    )).toBeGreaterThan(0)
    await page
      .getByRole("button", { name: "Connect", exact: true })
      .first()
      .click()
    const dialog = page.getByRole("dialog", { name: "Connect wallet" })
    await expect(dialog.getByRole("button", { name: /Connect with iPhone/ })).toBeEnabled()
    await expect(dialog.getByRole("button", { name: /Burrito Wallet Mobile/ })).toHaveCount(0)
    await expect(dialog.getByRole("button", { name: /Burrito Wallet Extension/ })).toBeVisible()
    await expect(dialog.getByRole("button", { name: /Keplr Mobile/ })).toBeVisible()
    await dialog.getByRole("button", { name: /Connect with iPhone/ }).click()
    await expect(dialog.getByTestId("phone-code")).toHaveText("001234")
    await expect(dialog.getByRole("timer")).toHaveText(/Expires in [0-2]:[0-5]\d/)
    await expect(dialog.getByText(/Read only. No transactions/)).toBeVisible()
    if (mobile) {
      await expect(dialog.getByText("Return to this tab after approving.")).toBeVisible()
      await expect(
        dialog.getByRole("link", { name: "Open Burrito Wallet" })
      ).toHaveAttribute("href", "burrito-wallet://wallet/connect/" + id)
    } else {
      await expect(
        dialog.getByRole("img", { name: /login QR/ })
      ).toHaveAttribute("src", /^data:image\/png;base64,/)
    }
    expect(await dialog.innerHTML()).not.toContain(secret)
    if (mobile === !!test.info().project.use.isMobile) {
      await page.screenshot({ path: test.info().outputPath("login.png"), animations: "disabled" })
    }
    expect(
      await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)
    ).toBeLessThanOrEqual(1)
    if (mobile)
      await dialog.getByRole("button", { name: "Cancel connection" }).click()
    else await page.keyboard.press("Escape")
    await expect.poll(() => cancel).toEqual([id])
    await expect(page.getByTestId("phone-code")).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

for (const { decision, dropResponse } of [
  { decision: "approved", dropResponse: false },
  { decision: "declined", dropResponse: false },
  { decision: "approved", dropResponse: true },
  { decision: "declined", dropResponse: true },
  { decision: "approved", dropResponse: "partial" },
  { decision: "declined", dropResponse: "partial" },
]) {
  const scenario = dropResponse === "partial" ? "after a partial response"
    : dropResponse ? "after a lost response" : "with the original API"
  test(`Burrito phone login consumes one ${decision} result ${scenario}`, async ({ page, baseURL }) => {
    if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Local test only")
    const calls: string[] = []
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    const id = "c".repeat(64)
    const secret = "d".repeat(64)
    const address = "terra19g4z52329g4z52329g4z52329g4z52328va4ma"
    let chainId = ""
    let deliveryId = ""
    const expectedCalls = dropResponse ? ["start", "result", "result"] : ["start", "result"]
    await page.routeWebSocket(/.*/, socket => socket.close())
    await page.route(/^https?:\/\//, async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === "https://api.burrito.money" && url.pathname.startsWith("/v1/wallet/pair/")) {
        const op = url.pathname.split("/").pop()!
        calls.push(op)
        if (op === "start") {
          chainId = request.postDataJSON().chainId
          return route.fulfill({ json: {
            id, secret, pin: "020304", expiresAt: Date.now() + 120000,
            resultMode: dropResponse ? "retry-once-v1" : undefined,
          } })
        }
        expect(op).toBe("result")
        if (dropResponse && calls.length === 2) {
          deliveryId = request.postDataJSON().deliveryId
          expect(deliveryId).toMatch(/^[a-f0-9]{64}$/)
          if (dropResponse === "partial") {
            return route.fulfill({ contentType: "application/json", body: '{"status":"appro' })
          }
          return route.abort("internetdisconnected")
        }
        expect(request.postDataJSON()).toEqual({ id, secret, ...(dropResponse ? { deliveryId } : {}) })
        return route.fulfill({ json: { chainId, status: decision, ...(decision === "approved" ? { address } : {}) } })
      }
      if (url.origin === baseURL && ["document", "script", "stylesheet", "image", "font"].includes(request.resourceType())) {
        return route.continue()
      }
      return route.abort("internetdisconnected")
    })
    await page.goto("/privacy")
    await page.getByRole("button", { name: "Connect", exact: true }).first().click()
    const dialog = page.getByRole("dialog", { name: "Connect wallet" })
    await dialog.getByRole("button", { name: /Connect with iPhone/ }).click()
    await expect(dialog.getByTestId("phone-code")).toHaveText("020304")
    await expect(dialog.getByTestId("phone-code")).toHaveCount(0)
    expect(calls).toEqual(expectedCalls)
    expect(await dialog.innerHTML()).not.toContain(secret)
    if (decision === "declined") {
      await expect(dialog.getByRole("alert")).toContainText(/declined/i)
      await expect(dialog.getByRole("button", { name: /Connect with iPhone/ })).toBeEnabled()
    } else {
      await expect(dialog.getByText("Connected", { exact: true })).toBeVisible()
      const label = dialog.getByText("Burrito Wallet · Read only", { exact: true })
      await expect(label).toBeVisible()
      await expect(dialog.getByRole("button", { name: /Burrito Wallet Mobile/ })).toHaveCount(0)
      if (!dropResponse && test.info().project.use.isMobile) {
        for (const width of [440, 390, 320]) {
          await page.setViewportSize({ width, height: 667 })
          await expect.poll(() => label.evaluate(el =>
            Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight)
          )).toBeLessThanOrEqual(1)
          await expect(dialog.getByRole("button", { name: "Disconnect", exact: true })).toBeInViewport()
          await page.screenshot({ path: test.info().outputPath(`connected-${width}.png`), animations: "disabled" })
        }
      }
      await expect(dialog.getByRole("link", { name: "View account address" })).toHaveAttribute("href", new RegExp(address))
      await dialog.getByRole("button", { name: "Disconnect", exact: true }).click()
      await expect(dialog.getByRole("button", { name: /Connect with iPhone/ })).toBeEnabled()
    }
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    for (const field of [id, secret, "burrito-phone"]) expect(stored).not.toContain(field)
    if (dropResponse) expect(stored).not.toContain(deliveryId)
    expect(calls).toEqual(expectedCalls)
    expect(errors).toEqual([])
  })
}
