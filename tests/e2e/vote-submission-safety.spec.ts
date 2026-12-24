import { expect, test, type Page } from "@playwright/test"
import { installGovernanceFixtures } from "./fixtures/governance"

async function installFixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL!)
  if (origin.hostname !== "127.0.0.1") throw new Error("Local Vite fixture only")
  const hash = "AB".repeat(32)
  const address = "terra1amdttz2937a3dytmxmkany53pp6ma6dy4vsllv"
  // No wallet, secret, real signature or network submission. External requests
  // (including local Vite proxy routes) and all sockets are blocked.
  await page.routeWebSocket(/.*/, (socket) => socket.close())
  await page.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== "GET" || url.origin !== origin.origin ||
      /^\/(burrito-api|coingecko|keybase)(\/|$)/.test(url.pathname)) return route.abort()
    return route.continue()
  })
  await installGovernanceFixtures(page)
  await page.route(/\/cosmos\/bank\/v1beta1\/balances\//, route => route.fulfill({
    json: { balances: [{ denom: "uluna", amount: "2000000000" }], pagination: { next_key: null } }
  }))
  await page.addInitScript(({ address }) => {
    localStorage.setItem("burrito:preferred-wallet", "keplr")
    Object.assign(window, { __voteCalls: { sign: 0, dispatch: 0 } })
    Object.defineProperty(window, "keplr", { value: {
      enable: async () => {},
      getKey: async () => ({ name: "Offline fixture", bech32Address: sessionStorage.getItem("fixture-owner") || address })
    } })
  }, { address })
  const modulePath = "/src/app/wallet/walletAdapters.ts"
  await page.route((url) => url.origin === origin.origin && url.pathname === modulePath && !url.searchParams.has("original"), (route) => {
    const orig = new URL(route.request().url())
    orig.searchParams.set("original", "1")
    return route.fulfill({ contentType: "text/javascript", body: `
      export * from ${JSON.stringify(orig.href)};
      import { TxConfirmationUnknownError } from "/src/app/tx/broadcastOutcome.ts";
      export const getSignerAddressForConnector = async () => ${JSON.stringify(address)};
      export const connectProposalClientForConnector = async () => ({
        simulate: async () => 100,
        signAndBroadcast: async (sender, [msg]) => {
          window.__voteCalls.sign++;
          window.__voteCalls.deposit = msg.value.initialDeposit[0]?.amount;
          window.__voteCalls.sender = sender;
          window.__voteCalls.dispatch++;
          throw new TxConfirmationUnknownError(${JSON.stringify(hash)}, "columbus-5");
        }
      });
      export const connectStargateClientForConnector = async () => ({
        simulate: async () => 100, getSequence: async () => ({ accountNumber: 1, sequence: 0 }),
        sign: async () => {
          window.__voteCalls.sign++;
          return { bodyBytes: new Uint8Array(), authInfoBytes: new Uint8Array(), signatures: [] };
        },
        broadcastTx: async () => {
          window.__voteCalls.dispatch++;
          throw new TxConfirmationUnknownError(${JSON.stringify(hash)}, "columbus-5");
        }
      });
    ` })
  })
  return { address, hash }
}

test("a vote with a lost receipt keeps its hash without authorizing another vote", async ({ page, baseURL }) => {
  const { hash } = await installFixture(page, baseURL!)
  await page.goto("/proposal/99001")
  await page.getByRole("button", { name: "Vote", exact: true }).click()
  const submit = page.getByRole("button", { name: "Submit vote", exact: true })
  await expect(submit).toBeEnabled()
  // Two same-turn UI events can outpace React's disabled state. The
  // transaction guard must claim the action synchronously.
  await submit.evaluate((button) => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click() })
  await expectUnknown(page, hash)
  expect(await page.evaluate(() => (window as Window & { __voteCalls: object }).__voteCalls))
    .toEqual({ sign: 1, dispatch: 1 })
})

test("proposal blocks malformed deposits and submits exact units once even if the receipt is lost", async ({ page, baseURL }) => {
  const { address, hash } = await installFixture(page, baseURL!)
  await page.goto("/proposal/new")
  await page.getByPlaceholder("Burn community pool").fill("Local fixture")
  await page.getByPlaceholder(/We're proposing/).fill("Offline proposal")
  const deposit = page.locator("#initial-deposit-input")
  const button = page.getByRole("button", { name: "Submit", exact: true })
  await deposit.fill("1.000001")
  await expect(button).toBeEnabled()
  await deposit.fill("1,5")
  await expect(button).toBeDisabled()
  await deposit.fill("1.000001")
  await expect(button).toBeEnabled()
  await button.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click() })
  await expectUnknown(page, hash)
  expect(await page.evaluate(() => (window as Window & { __voteCalls: object }).__voteCalls))
    .toEqual({ sign: 1, dispatch: 1, sender: address, deposit: "1000001" })
})

test("restoring another Keplr owner clears the draft without overwriting recent recipients", async ({ page, baseURL }) => {
  const { address } = await installFixture(page, baseURL!)
  const other = "terra1" + "q".repeat(38)
  await page.addInitScript(({ address, other }) => {
    localStorage.setItem("burritoWalletOpen", "false")
    localStorage.setItem("burritoRecentRecipients:" + address + ":columbus-5", JSON.stringify([{ address: other }]))
    localStorage.setItem("burritoRecentRecipients:" + other + ":columbus-5", JSON.stringify([{ address }]))
  }, { address, other })
  await page.goto("/proposal/new")
  await expect(page.getByText("2000.000000 LUNC", { exact: true }).first()).toBeAttached()
  const panel = page.getByRole("complementary", { name: "Wallet panel" })
  const open = panel.getByRole("button", { name: "Open wallet", exact: true })
  await open.click()
  const send = panel.getByRole("button", { name: "Send", exact: true })
  await send.click()
  const amount = panel.getByRole("textbox", { name: "Amount", exact: true })
  await amount.fill("12.01")
  const balances = page.waitForRequest(request => request.url().includes("balances/" + other))
  await page.evaluate(other => {
    sessionStorage.setItem("fixture-owner", other)
    window.dispatchEvent(new Event("keplr_keystorechange"))
  }, other)
  await balances
  await expect(amount).toHaveCount(0)
  if (await open.isVisible()) await open.click()
  await send.click()
  await expect(amount).toHaveValue("")
  await expect(panel.getByText("Recent", { exact: true })).toBeVisible()
  for (const [owner, recipient] of [[address, other], [other, address]]) {
    const saved = await page.evaluate(owner => localStorage.getItem("burritoRecentRecipients:" + owner + ":columbus-5"), owner)
    expect(JSON.parse(saved!)).toEqual([{ address: recipient }])
  }
})

async function expectUnknown(page: Page, hash: string) {
  const status = page.getByRole("dialog", { name: "Confirmation unknown" })
  await expect(status).toBeVisible()
  await expect(status.getByRole("link", { name: /^ABABAB/ })).toHaveAttribute("href", new RegExp(hash + "$"))
  await expect(page.getByRole("dialog", { name: "Transaction confirmed" })).toHaveCount(0)
}
