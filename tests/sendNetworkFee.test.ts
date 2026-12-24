import { describe, expect, it } from "vitest"
import { availableForFee, calculateSendFee } from "../src/app/wallet/sendNetworkFee"

describe("send network fees", () => {
  it("uses Phoenix simulation and rounds the fee up instead of relying on a fixed reserve", () => {
    const fee = calculateSendFee(71_200, 0.015, "uluna")
    expect(fee).toEqual({ gas: "99680", amount: [{ denom: "uluna", amount: "1496" }] })

    const balance = 1_000_000n
    const required = BigInt(fee.amount[0].amount)
    // Neither the old 1,350 uluna reserve nor sending the entire balance covers this fee.
    expect(availableForFee(balance, balance - 1_350n, balance, true)).toBeLessThan(required)
    expect(availableForFee(balance, balance, balance, true)).toBe(0n)
  })

  it("rounds gas to the nearest unit, then charges at least one micro-unit without padding exact fees", () => {
    expect(calculateSendFee(1, 0.0075, "uluna")).toEqual({
      gas: "1", amount: [{ denom: "uluna", amount: "1" }]
    })
    expect(calculateSendFee(2, 0.5, "uusd")).toEqual({
      gas: "3", amount: [{ denom: "uusd", amount: "2" }]
    })
    expect(calculateSendFee(1_000, 0.015, "uluna")).toEqual({
      gas: "1400", amount: [{ denom: "uluna", amount: "21" }]
    })
  })

  it.each([0, -1, 1.25, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid simulated gas: %s", gas => {
      expect(() => calculateSendFee(gas, 0.0075, "uluna")).toThrow()
    }
  )

  it("rejects a safe simulation whose padded gas would be unsafe", () => {
    expect(() => calculateSendFee(Number.MAX_SAFE_INTEGER, 0.0075, "uluna")).toThrow()
  })

  it.each([0, -0.0075, NaN, Infinity])("rejects invalid gas price: %s", price => {
    expect(() => calculateSendFee(142_400, price, "uluna")).toThrow()
  })
})

describe("available balance for the fee", () => {
  it("preserves the exact one-unit boundary even beyond safe JavaScript number precision", () => {
    const balance = 9_007_199_254_740_993n
    expect(availableForFee(balance, balance - 1_496n, balance, true)).toBe(1_496n)
    expect(availableForFee(balance, balance - 1_495n, balance, true)).toBe(1_495n)
    expect(availableForFee(balance, balance + 1n, balance, true)).toBe(-1n)
  })

  it("only counts native funds for a CW20 transfer, even when sending MAX", () => {
    expect(availableForFee(50_000_000n, 50_000_000n, 1_496n, false)).toBe(1_496n)
    expect(availableForFee(50_000_000n, 1n, 0n, false)).toBe(0n)
  })
})
