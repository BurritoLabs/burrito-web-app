import type { Cw20Token } from "../data/terraAssets"
import type { AppChainKey } from "../appChains"

// Wallet balance discovery only, not a Swap list or an endorsement.
// Hexxagon 2026-12-28, cross-checked with each chain's token_info.
// See docs/production-refactor-notes.md for the import and exclusion criteria.
const additional: Record<AppChainKey, Cw20Token[]> = {
  lunc: [
    {"token": "terra1qqjukgt8ddhapd2tvwmzlzfz3ajzslmj9pjhanmf56t6tp502c7sd8uu0j", "symbol": "wANC", "name": "wAnchor", "decimals": 6},
    {"token": "terra1f0eqgy9w7e5e7up97vjudqwx38tesf8ylx75x2lv3nwm0clry0pqmgfy72", "symbol": "UST1", "name": "UST1", "decimals": 6},
    {"token": "terra1437qslye72t7qmmahn4t5chz50r8a62g45phwkquwpyu2l62u6ksqssgdg", "symbol": "cLUNC", "name": "Wrapped LUNC", "decimals": 6},
    {"token": "terra1nap4dxh9tv35v0ynd9m4k6zt6c0dq6weszc4j5m564kjls56hu7qcr56ch", "symbol": "cUSTC", "name": "Wrapped USTC", "decimals": 6},
    {"token": "terra1mnl9azefrqpmu888ar2u6zrcwr80hxlt3avf4300r576cw5ar7esvxsvj3", "symbol": "vFDUSD", "name": "Venus FDUSD (bridged)", "decimals": 6}
  ],
  luna: [
    {"token": "terra1uxk0lgyktspxlen3a2f2dnyclj8gjta2mwg0murwcyxflrlqk4aqey3pqt", "symbol": "QUEEN", "name": "QUEEN", "decimals": 6},
    {"token": "terra1snxd2zatvm37l8wxvnfj5u24k3k6qqtx3ut3mv8htmalsy32rkusd4m4ae", "symbol": "LINGO", "name": "LINGO Token", "decimals": 6},
    {"token": "terra13eekqp0zgj55arjuacpxqxzgqy2uydf5wzzqns9ddgpepj377afqflunf3", "symbol": "CLUNA", "name": "prism-cluna", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/cLUNA.svg"},
    {"token": "terra17r9jrknn2m0a8nuymhdpzhcnjz3c8veqszf6ajs7rkjz8zr3jtgqplhw2u", "symbol": "BASE", "name": "Rebase DAO", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/rebaseDAO.png"},
    {"token": "terra1jtrptenty4zxpvlupvpe43fk3xdzm4s4d4n7yfzdkn667xvw8nhsxlmnq3", "symbol": "HOONEY", "name": "Winnie the Pooh", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/hooney.png"},
    {"token": "terra1klxa4rxjgpg9xuaf5mwpgykpv7x9decrvgg3ejresupcne69cgdqzx5yhu", "symbol": "HERO", "name": "HERO", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/hero.png"},
    {"token": "terra1uaha4gdzn5dz5ela76x74rlah8954m8ehwjyq4v75hq7relx49tszzsh36", "symbol": "PYTH", "name": "Pyth Network (Wormhole)", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/pyth.svg"},
    {"token": "terra1zf90xr38pdgq0yjq2d56scclpfyu3ep4d720s9r2yw9gmwg7khaq0c30rl", "symbol": "FATMAN", "name": "FatManTerra", "decimals": 6, "icon": "https://raw.githubusercontent.com/astroport-fi/astroport-token-lists/main/img/fatman.png"}
  ]
}

export const walletCw20Directory = (
  chainKey: AppChainKey,
  registry: Record<string, Cw20Token>,
  launches: Record<string, Cw20Token>
) => {
  const directory = { ...registry, ...launches }
  // Do not start or report a partial scan while the normal registry is unavailable.
  if (!Object.keys(registry).length) return directory
  const symbols = new Set(Object.values(directory).map(t => t.symbol?.toUpperCase()))
  for (const token of additional[chainKey]) {
    if (!directory[token.token] && !symbols.has(token.symbol.toUpperCase())) {
      directory[token.token] = { ...token, source: "wallet-supplement" }
    }
  }
  return directory
}
