import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import QRCode, { type QRCodeToDataURLOptions } from "qrcode"
import "@burritolabs/ui/tokens.css"
import "../../../src/index.css"
import { AppChainContext } from "../../../src/app/appChainContext"
import { APP_CHAINS, type AppChainKey } from "../../../src/app/appChains"
import { WalletContext } from "../../../src/app/wallet/WalletContext"
import WalletAddressesModal from "../../../src/app/wallet/WalletAddressesModal"
import WalletPanel from "../../../src/app/wallet/WalletPanel"
import { openWalletPanel } from "../../../src/app/wallet/panelNavigation"

// Delay real QR results and synthetic clipboard writes independently. No wallet,
// clipboard permissions or live chain access are needed by this fixture.
type Request = { address: string; resolve: () => void; reject: () => void }
const qr: Request[] = []
const copies: Request[] = []
const wait = (requests: Request[], address: string) => new Promise<void>((resolve, reject) => {
  requests.push({ address, resolve, reject: () => reject(new Error("Synthetic failure")) })
})
const encode = QRCode.toDataURL
Object.assign(QRCode, {
  async toDataURL(address: string, options: QRCodeToDataURLOptions) {
    await wait(qr, address)
    return encode(address, options)
  }
})
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: (address: string) => wait(copies, address) }
})

const root = createRoot(document.getElementById("root")!)
const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } })
const forbidden = async (): Promise<never> => { throw new Error("No wallet access in receive tests") }
const showReceive = () => openWalletPanel({ view: "receive" })
const show = (screen: "panel" | "modal" | "closed", address: string, chainKey: AppChainKey) => {
  root.render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AppChainContext.Provider value={{ chainKey, chain: APP_CHAINS[chainKey], setChainKey: forbidden }}>
          <WalletContext.Provider value={{
            status: address ? "connected" : "disconnected", account: address ? { address } : undefined,
            walletReadyForTx: false, walletPreparingForTx: false, connectors: [],
            connect: forbidden, disconnect: forbidden, prepareWalletForTx: forbidden,
            startTx: forbidden, finishTx: forbidden, failTx: forbidden, setTxPhase: forbidden,
            showTxReceipt: forbidden, checkTxReceipt: forbidden, acknowledgeTxReview: forbidden,
            txState: { status: "idle" }, clearTx: forbidden
          }}>
            {screen === "panel" && <WalletPanel onNavigationReady={showReceive} />}
            {screen === "modal" && <WalletAddressesModal open onClose={() => root.render(null)} />}
          </WalletContext.Provider>
        </AppChainContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>
  )
}
export type ReceiveQA = { show: typeof show; qr: Request[]; copies: Request[] }
Object.assign(window, { receiveQA: { show, qr, copies } })
document.title = "Receive address fixture"
