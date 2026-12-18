import { useState } from "react"
import { createRoot } from "react-dom/client"
import MarketPairAssetIcon from "../../../src/pages/market/MarketPairAssetIcon"

export function MarketIconFixture() {
  const [tick, setTick] = useState(0)
  return (
    <>
      <button onClick={() => setTick(tick + 1)}>Refresh {tick}</button>
      <MarketPairAssetIcon symbol="FIRST" size={32} priority
        candidates={["https://fixture.invalid/slow", "https://fixture.invalid/fallback"]} />
      <div style={{ height: "170vh" }} />
      <MarketPairAssetIcon symbol="LATER" size={32} candidates={["https://fixture.invalid/later"]} />
    </>
  )
}

createRoot(document.getElementById("root")!).render(<MarketIconFixture />)
