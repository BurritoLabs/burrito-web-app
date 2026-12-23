import { expect, it } from "vitest"
import { unreviewedLowPackages } from "../scripts/reviewed-low-advisories.mjs"

const known = { name: "library", severity: "low", url: "https://example.org/known" }
const review = { library: [known.url] }
const check = (via: unknown[]) => unreviewedLowPackages({
  consumer: { severity: "low", via: ["library"] },
  library: { severity: "low", via }
}, ["consumer", "library"], review)

it("accepts the reviewed advisory and its low-severity consumer", () => {
  expect(check([known])).toEqual([])
})

it("rejects a second advisory without a change to package count", () => {
  expect(check([known, { ...known, url: "https://example.org/new" }])).toEqual(["consumer", "library"])
})

it("rejects missing, cyclic, mismatched and elevated advisory paths", () => {
  for (const via of [[], ["missing"], ["consumer"], [null], [{ ...known, name: "other" }], [{ ...known, severity: "high" }]]) {
    expect(check(via)).toEqual(["consumer", "library"])
  }
})
