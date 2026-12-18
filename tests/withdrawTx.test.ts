import { describe, expect, it } from "vitest"
import {
  resolveRewardSelection,
  rewardValidatorLimit,
  toggleRewardValidator
} from "../src/app/stake/withdrawTx"

const validators = Array.from({ length: 9 }, (_, i) => `validator-${i}`)
const nativeLimit = rewardValidatorLimit("burrito-native")

describe("withdraw rewards selection", () => {
  it("requires an explicit native choice above eight instead of truncating or selecting all", () => {
    const eight = validators.slice(0, 8)
    expect(nativeLimit).toBe(8)
    expect(resolveRewardSelection(eight, undefined, nativeLimit)).toEqual(eight)
    expect(resolveRewardSelection(validators, undefined, nativeLimit)).toEqual([])
  })

  it("keeps the chosen eight and allows swapping any one for the ninth", () => {
    const eight = validators.slice(1)
    expect(toggleRewardValidator(eight, validators[0], nativeLimit)).toEqual(eight)
    const seven = toggleRewardValidator(eight, validators[4], nativeLimit)
    expect(toggleRewardValidator(seven, validators[0], nativeLimit)).toEqual([
      ...eight.filter((address) => address !== validators[4]),
      validators[0]
    ])
  })

  it("does not add newly eligible validators or silently keep a partial withdrawal", () => {
    const choice = [validators[8], validators[0]]
    expect(resolveRewardSelection([...validators].reverse(), choice, nativeLimit)).toEqual(choice)
    expect(resolveRewardSelection(validators.slice(1), choice, nativeLimit)).toEqual([])
    expect(resolveRewardSelection(validators.slice(1), [], nativeLimit)).toEqual([])
  })

  it.each(["burrito-extension", "keplr", "keplr-mobile", "galaxy"] as const)(
    "keeps select-all and individual selection above eight for %s",
    (connector) => {
      const limit = rewardValidatorLimit(connector)
      expect(resolveRewardSelection(validators, undefined, limit)).toEqual(validators)
      expect(toggleRewardValidator(validators.slice(0, 8), validators[8], limit)).toEqual(validators)
    }
  )
})
