import { describe, expect, it } from "vitest"
import { formatSwapRate } from "../src/app/swap/amount"

describe("Swap exchange rates use whole tokens, not raw unit ratios", () => {
  it("normalizes both sides of the quote and rounds only at the end", () => {
    expect(formatSwapRate(1_000_000n, 250_000_000n, 6, 8)).toBe("2.500000")
    expect(formatSwapRate(250_000_000n, 1_000_000n, 8, 6)).toBe("0.400000")
    expect(formatSwapRate(3n, 2n, 0, 0)).toBe("0.666667")
    expect(formatSwapRate(10n ** 40n, 10n ** 28n, 18, 6)).toBe("1.000000")
    expect(formatSwapRate(1n, 1n, 6, 18)).toBe("<0.000001")
  })

  it("does not display nonsensical inputs as zero prices", () => {
    expect(formatSwapRate(1n, 2n, -1, 6)).toBe("--")
    expect(formatSwapRate(0n, 2n, 6, 6)).toBe("--")
  })
})
