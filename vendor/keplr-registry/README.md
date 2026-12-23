# Local Keplr chain metadata adapter

Source: `@chain-registry/keplr@1.74.598` (MIT; see LICENSE), npm tarball
`sha512-JVnjgDc7TR26CVukWwcxIJXUtYBb94Q9mzDevJnyOa+pVHBnqieX/JHMxgrJkRVfcx9m/HvwkKVRplIq48FoLA==`.
Private, non-published copy of esm/index.js and index.d.ts. The original
module imported the Cosmos wallet package solely for six address-prefix
strings and declared an unused crypto dependency. Both pulled in elliptic.
Keep the converter and its version parsing, generate those labels directly,
and retain the type-only packages. No transaction or key code belongs here.

Use a local file dependency so every compatible CosmosKit consumer uses this
same copy. Check `npm ls @chain-registry/keplr --all` and both audits after
upgrading. Remove this directory and the direct file dependency when an
upstream version supports our snake_case chain data without that dependency
path. Re-run the Keplr metadata tests and desktop/mobile connection flows.
