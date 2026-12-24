import { useEffect, useState } from "react"

// Age out indexed volumes even when the pool cache is never updated.
export function useVolumeClock(active: boolean, updatedAt: number) {
  const [tick, setTick] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const refresh = () => setTick(Date.now())
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener("pageshow", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("pageshow", refresh)
    }
  }, [active])
  return Math.max(tick, updatedAt)
}
