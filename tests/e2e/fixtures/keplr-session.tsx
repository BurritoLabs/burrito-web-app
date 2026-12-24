import { createRoot } from "react-dom/client"
import { useState } from "react"
import { WalletProvider } from "../../../src/app/wallet/WalletProvider"
import { useWallet } from "../../../src/app/wallet/WalletContext"
import type { WalletRuntimeSnapshot } from "../../../src/app/wallet/walletRuntimeBridge"

// The real owner and its foreground handlers, but no SDK relay, wallet or signing path.
const topic = "fixture"
const expiry = Math.floor(Date.now()/1000) + 600
const events = new EventTarget()
let live = true
let address = "terra1syntheticowner"
let signer = address
let paired = 0
let enabled = 0
const session = () => ({
  topic, pairingTopic: "pair", expiry, peer: { metadata: { name: "Keplr" } },
  namespaces: { cosmos: { accounts: ["cosmos:columbus-5:" + address] } }
})
const wallet = {
  walletName: "keplr-mobile", walletPrettyName: "Keplr Mobile",
  address: "terra1stale", isWalletDisconnected: true,
  client: {
    pairing: { topic: "pair", expiry }, keplr: {},
    signClient: {
      session: { getAll: () => live ? [session()] : [] },
      on: events.addEventListener.bind(events),
      off: events.removeEventListener.bind(events)
    },
    getOfflineSignerAmino: () => ({ getAccounts: async () => [{ address: signer }] })
  },
  async connect() { paired++; wallet.address = address },
  async update() { enabled++; wallet.address = address },
  async initOfflineSigner() {}
}
const runtime = {
  chainKey: "lunc",
  chain: { walletRepo: { getWallet: () => wallet, wallets: [wallet] } }
} as unknown as WalletRuntimeSnapshot

const emit = (name: string, target = topic) =>
  events.dispatchEvent(Object.assign(new Event(name), { topic: target }))

export function Session() {
  const walletState = useWallet()
  const [result, setResult] = useState("")
  const prepare = async () => {
    const ok = await walletState.prepareWalletForTx()
    setResult([ok, paired, enabled].join("/"))
  }
  return <main>
    <p>{walletState.account?.address ?? "Disconnected"}</p>
    <button onClick={() => void prepare()}>Prepare</button>
    <button onClick={() => { signer = "terra1different" }}>Replace cached signer</button>
    <button onClick={() => { address = "terra1second"; emit("session_update") }}>Change account</button>
    <button onClick={() => emit("session_delete", "unrelated")}>Remove other pairing</button>
    <button onClick={() => { live = false; emit("session_delete") }}>Revoke</button>
    <output>{result}</output>
  </main>
}

document.title = "Keplr session fixture"
localStorage.setItem("burrito:preferred-wallet", "keplr-mobile")
createRoot(document.getElementById("root")!).render(
  <WalletProvider runtime={runtime} onRuntimeRequested={() => {}}>
    <Session />
  </WalletProvider>
)
