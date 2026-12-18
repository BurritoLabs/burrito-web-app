import { expect, test, type Page } from "@playwright/test"
import QRCode from "qrcode"
import type { ReceiveQA } from "./fixtures/receive-address"

declare global {
  interface Window { receiveQA: ReceiveQA }
}

const a = "terra1qaaccountaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const b = "terra1qaaccountbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
const show = (page: Page, ...args: Parameters<ReceiveQA["show"]>) =>
  page.evaluate((args) => window.receiveQA.show(...args), args)
const settle = async (page: Page, kind: "qr" | "copies", index: number, address: string, fail = false) => {
  await expect.poll(() => page.evaluate(([kind, index]) =>
    window.receiveQA[kind][index]?.address, [kind, index] as const)).toBe(address)
  await page.evaluate(async ({ kind, index, fail }) => {
    const request = window.receiveQA[kind][index]
    if (fail) request.reject()
    else request.resolve()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }, { kind, index, fail })
}

test.beforeEach(async ({ page, baseURL }) => {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Local app required")
  const origin = new URL(baseURL).origin
  await page.route(/^https?:\/\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin || !["document", "script", "stylesheet", "font", "image"].includes(request.resourceType())) {
      await route.abort("internetdisconnected")
    } else if (url.pathname === "/src/main.tsx") {
      await route.fulfill({ contentType: "text/javascript", body: 'import "/tests/e2e/fixtures/receive-address.tsx";' })
    } else await route.continue()
  })
  await page.routeWebSocket(/.*/, (socket) => socket.close())
  await page.goto("/privacy")
  await expect(page).toHaveTitle("Receive address fixture")
})

test("receive opens with the address, QR, network and copy action together", async ({ page, isMobile }) => {
  const panel = page.getByRole("complementary", { name: "Wallet panel" })
  const qr = panel.getByRole("img", { name: "Wallet address QR code" })
  const copy = panel.getByRole("button", { name: "Copy address" })
  const address = panel.getByText(a, { exact: true })
  const network = panel.getByText("Terra Classic only", { exact: true })
  const sizes = isMobile ? [[390, 844], [375, 667], [430, 932], [320, 568]] : [[1440, 900]]
  await show(page, "panel", a, "lunc")
  await settle(page, "qr", 0, a)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => { await document.fonts.ready })
    await expect(qr).toBeVisible()
    for (const target of [qr, address, copy, network]) {
      if (width === 320) await target.scrollIntoViewIfNeeded()
      await expect(target).toBeInViewport({ ratio: 0.99 })
      expect(await target.evaluate((element) => {
        const box = element.getBoundingClientRect()
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      })).toBe(true)
    }
    expect(await address.evaluate((node) => {
      const bounds = node.closest("aside")!.getBoundingClientRect()
      const box = node.getBoundingClientRect()
      return box.left >= bounds.left && box.right <= bounds.right
    })).toBe(true)
    expect(await qr.evaluate((image) => image.getBoundingClientRect().width)).toBeGreaterThanOrEqual(200)
  }
  await copy.click()
  await settle(page, "copies", 0, a)
  await expect(panel.getByRole("button", { name: "Copied", exact: true })).toBeVisible()
  const warning = panel.getByText(/Some services require a memo/)
  await warning.scrollIntoViewIfNeeded()
  await expect(warning).toBeInViewport({ ratio: 0.99 })
  const toggle = panel.getByRole("button", { name: "Toggle wallet" })
  await toggle.click()
  await expect(qr).toHaveCount(0)
  await toggle.click()
  await settle(page, "qr", 1, a)
  await expect(network).toBeInViewport({ ratio: 0.99 })
  await expect(qr).toBeInViewport({ ratio: 0.99 })
  await expect(copy).toBeVisible()
})

for (const screen of ["panel", "modal"] as const) {
  test(`${screen}: QR and copy results belong to the current address and chain`, async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("ERR_INTERNET_DISCONNECTED")) errors.push(message.text())
    })
    const qr = page.getByRole("img", { name: "Wallet address QR code" })
    const copy = page.getByRole("button", { name: screen === "panel" ? "Copy address" : "Copy", exact: true })
    const copied = page.getByRole("button", { name: "Copied", exact: true })
    const showQr = page.getByRole("button", { name: "Show QR code" })
    await show(page, screen, a, "lunc")
    await copy.click()
    await settle(page, "copies", 0, a)
    await expect(copied).toBeVisible()
    if (screen === "modal") await showQr.click()
    await settle(page, "qr", 0, a)
    await expect(qr).toBeVisible()
    const first = await qr.getAttribute("src")
    expect(first).toMatch(/^data:image\/png;/)
    // Sample the rendered PNG, not just the encoder options: quiet zone and
    // finder marks must stay legible even over a dark wallet background.
    const pixels = await qr.evaluate(async (node, modules) => {
      const image = node as HTMLImageElement
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = image.naturalWidth
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(image, 0, 0)
      const unit = canvas.width / (modules + 8)
      const sample = (point: number) => {
        const pos = Math.floor((point + 0.5) * unit)
        return Array.from(ctx.getImageData(pos, pos, 1, 1).data)
      }
      return [0, 1, 2, 3, 4].map(sample)
    }, QRCode.create(a).modules.size)
    expect(pixels.slice(0, 4)).toEqual(Array(4).fill([255, 255, 255, 255]))
    expect(pixels[4][3]).toBe(255)
    expect(Math.max(...pixels[4].slice(0, 3))).toBeLessThan(80)

    await show(page, screen, b, "lunc")
    await expect(page.getByText(b, { exact: true })).toBeVisible()
    await expect(qr).toHaveCount(0)
    await expect(copied).toHaveCount(0)
    await expect(page.getByText("Loading QR code...")).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.receiveQA.qr.length)).toBe(2)
    await show(page, screen, b, "luna")
    await settle(page, "qr", 2, b, true)
    await settle(page, "qr", 1, b)
    await expect(page.getByText("QR code unavailable")).toBeVisible()
    await expect(qr).toHaveCount(0)
    await show(page, screen, b, "lunc")
    await settle(page, "qr", 3, b)
    await expect(qr).toBeVisible()
    expect(await qr.getAttribute("src")).not.toEqual(first)
    await qr.scrollIntoViewIfNeeded()
    await expect(qr).toBeInViewport({ ratio: 0.99 })
    if (screen === "modal") await page.getByRole("button", { name: "Close QR code" }).click()

    await copy.click()
    await show(page, screen, a, "lunc")
    await expect(page.getByText(screen === "panel" ? a : a.slice(0, 10) + "..." + a.slice(-6), { exact: true })).toBeVisible()
    await settle(page, "copies", 1, b)
    await expect(copy).toBeVisible()
    await copy.click()
    await copy.click()
    await settle(page, "copies", 3, a, true)
    await settle(page, "copies", 2, a)
    await expect(copy).toBeVisible()
    await copy.click()
    await settle(page, "copies", 4, a)
    await expect(copied).toBeVisible()
    await show(page, screen, a, "luna")
    await expect(copy).toBeVisible()
    await copy.click()
    await show(page, "closed", "", "luna")
    await expect(copy).toHaveCount(0)
    await show(page, screen, a, "luna")
    await expect(copy).toBeVisible()
    await settle(page, "copies", 5, a)
    await expect(copy).toBeVisible()
    await show(page, screen, "", "luna")
    await expect(copy).toBeDisabled()
    await expect(qr).toHaveCount(0)
    await expect(page.locator("vite-error-overlay")).toHaveCount(0)
    expect(errors).toEqual([])
  })
}
