import { createRoot } from "react-dom/client"
import { useState } from "react"
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query"
import "@burritolabs/ui/tokens.css"
import "../../../src/index.css"
import TxStatusModal from "../../../src/app/feedback/TxStatusModal"
import { WalletContext } from "../../../src/app/wallet/WalletContext"
import { useTransactionReceipt } from "../../../src/app/tx/useTransactionReceipt"
import { noteSignedTxForConfirmation } from "../../../src/app/tx/receiptJournal"
import { TxConfirmationUnknownError } from "../../../src/app/tx/broadcastOutcome"

const sender = "terra1" + "a".repeat(38)
const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
let nativeReads = 0
let tokenReads = 0
export function Fixture() {
  const receipt = useTransactionReceipt("luna", sender)
  const native = useQuery({ queryKey: ["wallet", "phoenix-1", "balances", sender], queryFn: () => ++nativeReads })
  const tokens = useQuery({ queryKey: ["cw20-balances", "phoenix-1", sender, "list"], queryFn: () => ++tokenReads })
  const [count, setCount] = useState(0)
  const forbidden = async (): Promise<never> => { throw new Error("No wallets in this fixture") }
  return <WalletContext.Provider value={{status:"disconnected", connectors:[], walletReadyForTx:false,
    walletPreparingForTx:false, connect:forbidden, disconnect:forbidden, prepareWalletForTx:forbidden, ...receipt}}>
    <button onClick={async () => {
      for (let click = 0; click < 2; click++) {
        if (!(await receipt.startTx("Synthetic transfer"))) continue
        setCount(n => n + 1)
        const hash = "AB".repeat(32)
        noteSignedTxForConfirmation(hash, "phoenix-1")
        receipt.failTx(new TxConfirmationUnknownError(hash, "phoenix-1"))
      }
    }}>Simulate repeated taps</button>
    <button onClick={async () => {
      if (!(await receipt.startTx("Synthetic transfer"))) return
      setCount(n => n + 1)
      await new Promise(resolve => window.addEventListener("fixture:lost-response", resolve, { once: true }))
      const hash = "AB".repeat(32)
      noteSignedTxForConfirmation(hash, "phoenix-1")
      receipt.failTx(new TxConfirmationUnknownError(hash, "phoenix-1"))
    }}>Begin waiting for wallet</button>
    <output aria-label="Accepted intents">{count}</output>
    <output aria-label="Balance reads">{native.data}/{tokens.data}</output>
    <TxStatusModal />
  </WalletContext.Provider>
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={cache}><Fixture /></QueryClientProvider>)
