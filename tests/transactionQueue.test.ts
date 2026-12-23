import { describe, expect, it } from "vitest"
import { runExclusiveTransaction } from "../src/app/tx/transactionQueue"

describe("transaction queue", () => {
  it("rejects a concurrent submission without queuing another approval", async () => {
    const events: string[] = []
    let releaseFirst: () => void = () => {}
    let markFirstStarted: () => void = () => {}
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve
    })

    const first = runExclusiveTransaction("phoenix-1:terra1", async () => {
      events.push("first:start")
      markFirstStarted()
      await firstGate
      events.push("first:end")
      return 1
    })
    const second = runExclusiveTransaction("phoenix-1:terra1", async () => {
      events.push("second:start")
      return 2
    })

    await expect(second).rejects.toThrow("already in progress")
    await firstStarted
    expect(events).toEqual(["first:start"])
    releaseFirst()
    await expect(first).resolves.toBe(1)
    expect(events).toEqual(["first:start", "first:end"])
  })

  it("does not block other accounts and recovers after a failure", async () => {
    const other = runExclusiveTransaction("columbus-5:terra2", async () => "other")
    const failed = runExclusiveTransaction("columbus-5:terra1", async () => {
      throw new Error("rejected")
    })

    await expect(other).resolves.toBe("other")
    await expect(failed).rejects.toThrow("rejected")
    await expect(
      runExclusiveTransaction("columbus-5:terra1", async () => "recovered")
    ).resolves.toBe("recovered")
  })
})
