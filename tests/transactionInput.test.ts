import { describe, expect, it } from "vitest"
import { toMicroAmount as swap } from "../src/app/swap/amount"
import { toMicroAmount as send } from "../src/app/wallet/walletPanelUtils"
import { toMicroAmount as stake } from "../src/app/stake/stakeTx"
import { toMicroAmount as contract } from "../src/app/contract/contractHelpers"
import { formatAmountInput, toMicroAmount as deposit } from "../src/app/governance/proposalFormat"
import { parseTokenAmountToBaseUnits } from "../src/app/launchpad/cw20"
import { formatSlippageTolerance } from "../src/app/launchpad/pool"

describe("transaction input never changes the amount while parsing it", () => {
  it.each(["1,5", "1,000", "-2", "1.2.3", "1e3", "1 2", "1.0000001", "12LUNC", "0x10"])(
    "does not sign a different number for %s", input => {
      expect([send(input, 6), swap(input, 6), ...[stake, contract, deposit].map(parse => BigInt(parse(input)))])
        .toEqual([0n, 0n, 0n, 0n, 0n])
      expect(() => parseTokenAmountToBaseUnits(input, 6)).toThrow()
    })
  it.each([["1.000001","1000001"],[".25","250000"],["9007199254740993.000001","9007199254740993000001"]])(
    "converts %s with no floating point rounding", (input, units) => {
      for (const parse of [stake, contract, deposit]) expect(parse(input)).toBe(units)
      expect(deposit(formatAmountInput(units))).toBe(units)
      expect(send(input, 6)).toBe(BigInt(units))
      expect(swap(input, 6)).toBe(BigInt(units))
    })
  it("checks zero- and eight-decimal tokens, not just LUNC", () => {
    for (const parse of [send, swap]) {
      expect(parse("1.1", 0)).toBe(0n)
      expect(parse("0.00000001", 8)).toBe(1n)
      expect(parse("10.000000009", 8)).toBe(0n)
    }
  })
  it("rejects malformed slippage instead of multiplying the tolerance", () => {
    expect(() => formatSlippageTolerance("0,5")).toThrow()
    expect(formatSlippageTolerance("0.5")).toBe("0.005")
  })
})
