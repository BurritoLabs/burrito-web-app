import { describe, expect, it } from "vitest"
import { CHAIN_RUNTIME_CONFIG } from "../src/app/config/chainConfig"
import registry from "../specs/wallet/chain-registry.v1.json"

describe("shared wallet read endpoints", () => {
  it.each(Object.values(CHAIN_RUNTIME_CONFIG))("keeps the $key fallback order aligned", ({ key, endpoints }) => {
    // A new source fingerprint alone must never bless an outdated fallback.
    const entries = registry.chains.filter(chain => chain.key === key)
    expect(entries).toHaveLength(1)
    expect(entries[0].endpoints).toEqual(endpoints)
  })
})
