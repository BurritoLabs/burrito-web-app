# Production Refactor Notes

## Display price clock check — 2026-12-28

- In `src/app/data/prices.ts`, a complete fresh response could be discarded if the device clock lagged the web/API clocks by about 10 s. Wallet and Swap would then query rate-limited public providers. For a shared quote ahead by more than 5 s and at most 30 s, check the site's own HTTPS date using a time-limited, uncached, credential-free HEAD to `/`. No time request for ordinary quotes or cached data.
- Reject an unconfirmed offset. Account for the round trip and HTTP Date granularity; retain the 5 s quote tolerance against the confirmed clock, the stale flag and 5 min expiry. No system clock changes, new services, transaction amounts, signing or broadcast changes.
- `tests/prices.test.ts` covers shared concurrent reads, expiry and fallback on bad, slow, cached or unavailable time responses. Browser checks use controlled display data only.

## Classic CW20 optional logo read — 2026-12-28

- Both configured Classic LCDs return HTTP 500 for BTEST's unsupported `marketing_info` (cw20_legacy, code 3, no admin), but HTTP 200 for `token_info`. In `src/app/data/terraAssets.ts` omit only this optional query for the exact columbus-5 contract. Do not infer capabilities from a ticker or add the token to the trusted list.
- `tests/terraAssets.test.ts` checks metadata, primary-node failure and backup reads, and logo lookup on Phoenix. Balance requests, endpoint policy, caches, signing and broadcast are unchanged.

## CW20 wallet maintenance candidate — 2026-12-28

- Wallet-only discovery in `walletCw20Directory.ts` and `useWalletAssets.ts`: 5 additional columbus-5 and 8 phoenix-1 addresses. Not a verified list, a pair list, or a source of prices. Existing registry and launch entries win. Skip a conflicting symbol or address; respect user hiding. No new upstream JS is loaded by the app.
- To review an update, compare all Burrito registry pages per chain, Terra's `cw20/tokens.json`, and the existing Phoenix Cosmos list against [Hexxagon Classic](https://github.com/hexxagon-io/chain-registry/blob/main/cw20/tokens/mainnet/terra.js) and [Terra](https://github.com/hexxagon-io/chain-registry/blob/main/cw20/tokens/mainnet/terra2.js). This snapshot used Git blobs `97aa72ba058dd6716ab2c537121499b8b218844b` and `dd1db04ca16277dcd1ee691f68e26c414094bbb1`. Parse data only. Exclude IBC/factory rows and duplicates. Verify the LCD network, Bech32 address, matching symbol and decimals, positive supply and no ticker collision. Recheck with public CW20 token_info, never a customer account. Of 69 candidates, 13 met this import policy. Review manually before changing the snapshot.
- `terraAssets.ts` isolates malformed legacy entries and retains a missing icon only from the same chain, contract and exact ticker. `cw20.ts` distinguishes missing contracts from explicit zero, expires misses individually and keeps prior timestamps. Wallet page and drawer distinguish outstanding/failed reads from an empty wallet. Last-known rows after a failed scan are display-only, excluded from the Swap selector fallback. No changes to signatures, fees, connectors, user preferences, contract messages or broadcast.
- Regression: walletCw20Directory, cw20RegistryResilience, cw20BalanceIntegrity, walletFinancialAccuracy, and desktop/mobile financial-accuracy fixtures. Keep the old production build available; this change needs no database, API or storage migration.

## First-party iPhone browser login — 2026-12-28

- Enable the read-only connector in production on app.burrito.money only. The phone link and desktop QR carry a single-use request identifier, not the PIN or browser secret.
- ConnectModal and WalletProvider keep the pairing tab-scoped. walletAdapters refuses both signing entry points; this is not a transaction signer. Keplr, extension recovery, fees, contract addresses and transaction builders are unchanged.
- Confirm decline, cancel, expiry and one approval per attempt. A dropped terminal response is recoverable only when the API advertises that capability. See [iPhone login](./iphone-browser-login.md) for exact rollback and device checks.

## Keplr mobile handoff and single-submit receipts — 2026-11-27

- One outstanding Keplr authorization; returning to the tab or restoring a valid session must not start another approval.
- Transaction submission and read retries are separate: reuse neither a signature request nor a network write after an ambiguous reply. Chain inclusion is not inferred from mempool cache.
- Keep the original chain and public receipt pointer in this tab through a refresh. Checking a receipt only reads the chain; closing its panel does not authorize a new transaction.
- On browsers with Web Locks, an outstanding transaction also blocks submission from a second Burrito tab without sharing wallet details. WalletConnect's legacy storage migration no longer consumes the app's saved connector preference.
- QA uses controlled wallet callbacks and synthetic receipts, not live signatures or production broadcasts. Fees, chain endpoints, messages, slippage and the wallet drawer position are not part of this change.

## Observed candle closeout — 2026-11-06 (Toronto)

- Static candle snapshots now aggregate only actual observed swaps and include
  tradeCount. Empty intervals and times before the first swap are not invented.
  Existing legacy zero-volume snapshot fills are excluded at the packaged-data
  boundary; explicitly observed zero-volume buckets remain valid.
- Quiet chart ranges offer a wider history range and show the latest observed
  swap time only when the actual recent-trade source supplies it. Collector
  bucket start times are not mislabeled as exact swap times.
- No brand, fee, signing, public route, production environment or server schema
  changes. The live sample's empty one-hour range was a real trading gap, not
  proof of a broken collector. Local focused tests and light/dark desktop/mobile
  component acceptance pass; exact-source CI and post-release checks still gate
  production publication.

## Web release candidate — 2026-11-06 (Toronto)

- User authorized publishing the verified Web optimizations. Release preparation
  uses a separate source checkout, preserves the current production market-data
  refreshes and Cloudflare build variables, and retains the previous deployment
  as a rollback target. Existing dirty generated dist files are excluded.
- Dashboard has independent bounded sources, LCD recovery for failed FCD reads,
  explicit unavailable/partial states and section retry controls. Missing network
  metrics no longer become zero. Dashboard navigation and the /dashboard alias
  lead to the canonical root; lazy loading reduces initial JS. Compact staking
  totals retain accessible full values. Brand geometry/assets are unchanged.
- Wallet/history use verified token precision, display unknown raw units and
  block precision-dependent sends. CW20 pricing is contract-keyed rather than
  native-ticker based. Classic tax response validation and availability guards
  block unconfirmed bank sends; cold panel navigation preserves the selected
  asset. Fee amounts, destination addresses and public chain IDs are unchanged.
- CW20 registry pagination remains backwards compatible with the legacy API.
  Full registry pagination and new server diagnostic retention are separate API
  releases, not claims made by this Web deployment. The origin's unrelated
  studio changes and all native/store artifacts remain untouched.
- Compatible dependency updates and the exact-version/hash-bound deepmerge
  postinstall fix are described in dependency-audit.md. The existing audit
  baseline and bundle budgets are not increased. Release validation must run
  after a clean install so that patch delivery, not only the current node_modules,
  is exercised. Controlled browser tests do not establish funded transaction or
  physical-device acceptance.

## Dependency-only follow-up — 2026-10-11

- Updated only compatible build/test/polyfill lockfile resolutions and pinned
  Vitest 4.1.11 on top of the isolated Market candidate. No application source,
  production-dependency lock entry, wallet transaction logic, fees, public
  routes, brand assets or shared UI version changed.
- Added an explicit development-inclusive moderate-or-higher audit gate to
  `verify`, frontend CI and the existing weekly/manual audit workflow. Retained
  the separate production-only low-risk baseline without new exceptions.
- Fresh installation and lint, 341 unit tests, TypeScript, wallet-spec and
  market-asset checks pass. Full graph audit has 17 low/no elevated findings;
  production scope retains 12 low/no elevated findings. Reviewed source and
  focused dependency controls are described in `dependency-audit.md`.
- Build output remains outside tracked `dist`. Actual module provenance catches
  the browser PBKDF2 entry point, which passed 16 public-vector checks. Bundle
  budgets remain unchanged: initial JS 146.5 KiB gzip, wallet static load
  1022.4 KiB gzip. Complete browser/CI outcomes are recorded with the candidate
  PR; neither dependency audit nor controlled tests establish genuine-wallet
  lifecycle or real transaction acceptance. No deployment or store upload.

## Current validator-candidate extension pairing — 2026-09-30 (Toronto)

The unchanged Web source at `308262efcaf8b126b4db52a20841e99627b94973`
has a new isolated production-mode build paired with actual Burrito extension
runtime `8638a120ec648dc45b39332afb32b1d9a5779dc6`, exact ZIP SHA-256
`74c6a789d1b11bf05543e61b909cd99dcbd8f56316783b98f8b09cfd94a129b6`.
UTC evidence crosses into October 1. No product source, CSS, brand, dependency,
deployment environment, personal browser or existing `dist` was changed.

The production build passes the existing bundle budgets: initial JS 145.5 KiB
gzip and wallet-runtime static load 1021.4 KiB gzip. Its 550 tracked non-doc
source files and 156 outputs are recorded before actual browser use. This
build uses an empty envDir and scrubbed inherited environment, existing locked
dependencies, and the current source release label. It is not a deployed-
configuration build, fresh dependency installation, native handoff, or renewed
unit/security audit. Existing PURE-comment, vm-browserify eval and large-chunk
build warnings remain; the previously passing unit/CI evidence is separate.

Actual local frontend + installed-extension pairing passes **352/352 checks**
on its first run, including inventory and locator assertions, not 352 distinct
product features. Only exact `https://app.burrito.money` build-inventory files
are served locally with their recorded bytes; no provider, worker, account or
storage state is injected. New unfunded wallets A/B are created through UI,
recovery words counted only, and passwords stay in memory.

- Cancel Classic grants nothing; explicit Classic approval is scoped to
  Classic. Cancelling a Terra upgrade preserves that earlier grant, and Terra
  access requires its own approval. Closing the Web panel leaves the existing
  extension review pending and the network control disabled.
- Refresh restores an already-authorized account without another review.
  Extension lock, site revocation and Web Disconnect clear the Web identity.
  Unlock alone does not reconnect; the explicit reconnect action is checked.
- Adding B invalidates A's Web identity. B has no inherited grant and shows its
  own full address after approval. Switching back to A invalidates B, clears
  previous access and requires explicit connection; A's original address is
  restored. Real extension Site connections UI verifies network grants.
- The actual Connect and wallet-address dialogs pass 1440x900/390x844,
  light/dark identity, nonblank UI, no framework overlay and containment
  checks. QR open/close and full-address equality are exercised separately.
  Thirteen masked screenshots are retained; root inspected seven, including
  all four representative dialog/theme/viewport combinations. Approval capture
  uses a wide browser viewport, not native action-popup geometry. Masks are
  QA redaction, not product UI; this is not mobile-browser extension support.

Windows Chromium 151.0.7922.34 / existing Playwright 1.62.1 were used because
the Browser plugin is absent. Browser offline/routes/dead-proxy/DNS rules block
external requests: 219 reads and 20 HTTP write attempts blocked, zero external
HTTP responses or WebSocket attempts. No signature/broadcast/transfer was
requested. Console: zero page or unexpected errors, 175 blocked-resource
errors and 68 warnings (24 unused-preload, 44 unclassified). This is not a
warning-free console or successful service-health/data test.

Final integrity/cleanup **1020/1020 checks** pass. The test wallet is normally
locked, the browser is closed, its retained profile has no remaining exact-
profile Chrome process, and original source/dist/unrelated workspace files
remain unchanged. Evidence is outside the repository at
`C:/Users/fengz/.codex/artifacts/burrito-wallet/web-validator-pairing-20260930/`:
`run-T7rAc3/acceptance.json` SHA-256
`0caf36b9749389b4839a4130ba0771decc86be72cd09ad66be84de633da1e016`;
`final-verification.json` SHA-256
`ae9f7a8148d1a29b69e676d5e44d954e0e6b7cfa9842bf8dfd23dc04b2adb5db`.
Build/source inventories, execution helpers and screenshot hashes are retained.

This closes this exact candidate's local Burrito/Web account-access pairing
gap. Genuine Keplr auto-restore/lock/revoke policy below remains unresolved;
production consumers/configuration, WalletConnect/native pairing, successful
signing/execution and original release gates are not promoted by this run.

## Native recovery review privacy disclosure — 2026-09-30

Web source `1b488f9c3a058b9b4dcdbf954e6eea346c2dd373` aligns the local
privacy-policy draft with mobile saved-recovery source `9695e42`. It describes
device-owner authentication, locally selected individual words, screen-reader
access to the selected word, no phrase handoff to the embedded website, and
hiding on Finish/background. Hiding is explicitly distinct from deleting the
saved wallet or guaranteeing physical erasure of every memory copy. Extension
password verification remains separately described. This is a factual client
flow update, not owner approval of provider practices or legal/store answers.

Validation: 277 unit tests / 43 files, TypeScript project build, changed-file
ESLint, production build and existing bundle budgets pass. The existing privacy
browser suite passes four desktop/mobile cases with added copy assertions.
No dependencies, diagnostic transport, wallet logic, branding or CSS changed.
The four existing untracked workspace entries were left untouched.

Actual local production `/privacy` verification passes 107 checks at 1440x900
and 390x844, light/dark: URL/title, nonblank policy, no framework overlay,
theme-button interaction, theme persistence after reload, reachable contact,
updated custody/retention copy and horizontal containment. Twelve screenshots
and fresh DOM snapshots are saved; root inspected four representative images.
The existing scroll-to-top control appears in scrolled mobile captures; the
new recovery paragraphs are readable. This is not native-device testing.

Chromium 151.0.7922.34 / existing Playwright 1.62.1 were used because Browser
plugin was absent. All external traffic was blocked: 24 GET attempts and 24
matching network console errors, zero warnings, zero page errors and zero
WebSockets. Attempts were to the three existing LCD endpoints and Google Fonts.
There were no wallet connections, approvals, signatures or external responses.
Both owned contexts and browser closed normally. Console is not error-free;
only the expected blocked-network errors are accepted by this bounded check.

Evidence and reproduction helpers remain outside the repository:
`C:/Users/fengz/.codex/artifacts/burrito-wallet/privacy-native-backup-20260930/`,
including `build.mjs`, `build-result.json`, `inspect.cjs`, and
`visual-JGk96j/acceptance.json`. The build is isolated under that directory;
existing deployment output was not replaced. Bundle results: initial JS
145.5 KiB gzip, wallet-runtime static imports 1021.4 KiB gzip (budget 1025 KiB).
Existing dependency PURE/eval and chunk-size build warnings remain.

This draft was not deployed. Published-policy accuracy, actual provider
retention/access decisions, hardware authentication, spoken accessibility,
Android runtime and small-phone/iPad acceptance remain open; these local
rendered checks do not close them. Current-head CI must be assessed separately.

## Empty Keplr connection guidance — 2026-09-30

The desktop Keplr connector now maps the exact official 0.13.52 empty-keyring
error to an instruction to create or import inside the Keplr extension, then
connect again. Other messages, cancellation, non-Error fallback, Burrito's
mapping, adapters, session ownership, storage and restoration policy are unchanged.
The unresolved active-owner lifecycle gate below remains open.

Local lint, 277 unit tests in 43 files, wallet-spec verification, TypeScript,
production build and bundle budgets pass. The initial selected browser run
passed 56 cases with two intentional desktop skips. Four final targeted cases
also pass: empty Keplr retries count actual fixture enable calls, no automatic
Burrito account request occurs, explicitly choosing Burrito clears the error and
connects, and Keplr cancellation retains its original message. These are
controlled-provider tests, not installed-wallet approval evidence.

Separately, the actual official empty Keplr and empty Burrito extension were
loaded in a new retained test profile. The local production artifact at the
intercepted exact Web origin passed 47 checks at 1440x900/light and 390x844/dark:
actionable alert, usable retry controls, no borrowed account or Burrito review,
no remembered failed session, viewport containment, close/focus and disconnected
reload. Screenshots were visually inspected. No wallet creation, import, approval,
signature, funded account or live API request was used. This narrow desktop
viewport does not establish mobile-browser extension support.

An earlier attempt timed out during fresh-extension discovery before Connect;
it is retained as failed setup, not a product pass. The final discovery recorded
Burrito compatibility first, then independent Keplr after a normal reload. The
run does not claim automatic first-document discovery. There were no uncaught
page errors or external HTTP responses; 49 blocked-resource messages and one
blocked Keplr telemetry error were expected under browser-level offline/routes/
DNS restrictions, not a verified OS firewall. Existing production-build warnings
about large chunks, vm-browserify eval and a stripped annotation remain.

Evidence: `C:/Users/fengz/.codex/artifacts/burrito-wallet/keplr-empty-copy-20260930/`,
final `actual-4lDDzt/acceptance.json`, build `build-kPn9gG/candidate-build.json`.
The build pins 412 source files and 156 outputs and uses the unchanged local
dependencies, not a fresh install. No tracked distribution files, publication,
store, native signing or simulator data changed. iMac still has 7.2 GiB free;
new dedicated simulator permission is recorded but old-cache deletion is not.

## Genuine Keplr active-owner lifecycle findings — 2026-09-30

Documentation-only checkpoint; no product behavior, dependencies, typography,
brand, signing, or deployment changed. The tested Web runtime remains `258c6ce`,
Burrito extension runtime `007bfa8`, and official Keplr 0.13.52 (CRX SHA256
`452668db29ec1276c785b2114d781460dbd6a758857f4c24a4ce9184252212bf`).

Prior normal-UI dual-account acceptance passed 62 named checks in each of two
complete fresh-profile replays. That established the listed account-access,
identity isolation, refresh/disconnect and chain-race scenarios, not all Keplr
lock or permission semantics. The follow-up used fresh unfunded accounts,
actual wallet pages and local production artifacts routed at the exact Web
origin, with external HTTP/WebSockets blocked. It reproduced stale Web account
display after Keplr lock or site revocation, followed by automatic unlock or
permission prompts on reload. No signature, broadcast, live balance, or real
funds operation was used to reach these observations.

`requestApproval: false` currently does not make the Keplr adapter passive.
Fixed-package source also shows that `getKey` / `getKeysSettled` first ensure
interactive unlock and access; they cannot replace `enable` as silent probes.
Normal lock/unlock/site revocation do not emit the supported account-change
event. Do not equate a cached displayed address with currently confirmed access,
or claim the observed prompts automatically approve access. The interaction
policy choice is unresolved and recorded in the quality gates; no quieter but
functionally reduced recovery flow has been substituted without that decision.

Evidence is outside the repository under
`C:/Users/fengz/.codex/artifacts/burrito-wallet/keplr-active-owner-20260930/`.
It retains the interactive probe's setup/locator/cleanup failures, the complete
narrow replay, and subsequent verification. The narrow replay's reproduction
checks being true are not a release pass: its four lifecycle expectations are
explicitly false. Early cleanup read an already-open permission list after a
second window re-granted access; that is UI evidence only, not proof of an empty
persistent permission store. Final cleanup requires popup reload before clearing
and another reload to verify. Retained QA profiles are not included in evidence
archives and must not be reused or deleted without authorization.

Final desktop `run-KBRAbm` completed 55 reproduction/helper assertions, observed
the re-granted QA site after reload, explicitly cleared it, and verified the
empty list after another reload. Both wallets were normally locked and the
browser closed. Its status remains `findings-confirmed`, not passed: all four
desired lifecycle expectations are false. Earlier `run-O9d3tw` and `run-F2liPO`
did restore the account before cleanup failed on an incorrect assumption that
reload returns Keplr to Home; their stale failure-stage labels must not be read
as evidence of failed account restoration or a desktop/narrow discrepancy.

No full-suite, native, CI, live-service, or store gate is promoted by this note.
The earlier dual-account evidence remains separately sealed at
`C:/Users/fengz/.codex/artifacts/burrito-wallet/keplr-accounts-20260930/`.

## Proposal tally text and full detail-page gates — 2026-09-30

Following `8e28bb6`, the status pills passed, but that did not cover the four
vote-percentage values. A populated, offline baseline measured light-theme
Yes/No/Veto/Abstain at 2.15/2.33/3.11/1.56:1 against a required 4.5:1.
The final baseline matrix reproduced 16 light-theme failures; 16 dark-theme
cases passed. The four text classes now use the existing shared success,
danger and warning tokens. Chart segments, borders, typography, brand,
wallet logic and transaction execution are unchanged.

`governance-details.spec.ts` adds 32 cases: both chains, both themes, all four
proposal states, desktop 1440x900 and touch/mobile 390x844. Tests enter from
the real Governance list, require a loaded tally and four visible percentage
nodes, expand/collapse the description, check overflow/page errors, and run
whole-page Axe with the existing decorative `aria-hidden` exclusion. Each
of the four changed values must also appear in the scoped contrast passes;
empty violations/incomplete arrays alone are insufficient. Whole-page manual
review items are retained as attachments, not declared passing or suppressed.
This is not a complete WCAG certification: fixture validators, individual votes
and deposit lists remain empty, and no wallet is connected or transaction sent.

Local full dev suite: 173 pass / 3 intentional platform skips. Production
governance suite: 40/40; lint, 265 unit tests, TypeScript,
production build and bundle budgets pass. Production dependency audit remains
12 low and zero moderate/high/critical, not a full-tree dependency clearance.
The isolated dependencies are copied from the previously verified lock-matched
installation; final-head CI must provide its own fresh-install result.
The 32 new production cases record 2,560 console messages with no truncation:
expected blocked-network failures and preload warnings, no uncaught page errors.
The wider 40-case suite records 4,560 messages and drops 422 at the existing
per-test cap; it is not evidence of complete error-free online service logs.

Evidence: `C:/Users/fengz/.codex/artifacts/burrito-wallet/proposal-details-20260930/`.
The initial cold-dev-server invalid-hook failure and early test-authoring
failures (ambiguous Deposit link and overbroad manual-review assertion) are
retained alongside the corrected baseline and final production evidence.
The previously sealed pairing evidence was not modified; this CSS-only runtime
change does not claim a new installed-extension/native/signing acceptance run.
Full-suite and subsequent exact-head CI results are retained in this collection
rather than creating a documentation-only follow-up that retriggers CI.

## Populated governance contrast and installed-runtime pairing — 2026-09-30

The documentation-only follow-up `cead7fe` did not stay green: Frontend run
`36767576636` passed install/lint/unit/audit/build/budgets but failed mobile dark
Governance. A real Voting proposal arrived before Axe and exposed 4.2:1 text
contrast instead of the required 4.5:1. The earlier passing empty/timing-dependent
scan did not prove populated status labels were accessible. This was a real
palette defect, not grounds to retry CI unchanged or weaken the contrast rule.

An offline production baseline with all four states reproduced 10/16 failures:
all four light-theme labels and dark Voting at both viewport widths. The new
permanent tests also failed 8/8 before the fix. Governance list/detail status
pills now use the existing shared info/warning/success/danger foreground and
soft-background tokens. Typography, brand, chain data and transaction logic are
unchanged. The generic Governance quality gate waits for a fixture proposal;
the additional tests require each visible label and a measurable Axe result on
both chains, both themes and list/details at desktop/mobile sizes: 64 checks
inside 8 tests. No empty-state pass or contrast exclusion is used.

Final local checks: full dev suite 141 pass / 3 intentional platform skips;
selected production wallet/quality/status suite 88/88; lint, 265 unit tests,
TypeScript build, production build, existing bundle limits and production audit
pass. Audit remains 12 low, zero elevated in production, not full-tree clearance.
All browser runs are isolated offline API fixtures, not governance execution or
live-data acceptance. Zero uncaught page errors; full dev console samples retain
8,987 messages and drop 3,693 at the existing cap, production retains 5,972 and
drops 2,940. These are not complete error-free online-service logs.

Before the palette change, exact runtime `4e894ff` / docs head `cead7fe` also
passed 205/205 actual installed-extension pairing assertions with unchanged
extension `007bfa8` / ZIP `d9fc83e7...26c22d`. A separate 105/105 focused run
held its exact production lazy chunk, queued and cancelled an unstarted mobile
handoff through UI, opened a real extension review, then released unchanged
code. Original dialog/focus and pending network lock survived 122 rendered
frames / 1005 ms; real Cancel left no grant after reload. This proves that
observed account-access boundary, not completed WalletConnect pairing or signing.
Both new unfunded QA wallets were locked normally, contexts closed and exact
profile Chrome process counts were zero. Profiles are retained, not deleted.

Persistent evidence collection:
`C:/Users/fengz/.codex/artifacts/burrito-wallet/installed-runtime-pairing-20260930-4e9256842eaa44dcb6879751753b05c6/`.
It retains the failed CI log, initial probe's detached-node failure, corrected
baseline, candidate tests/screens and source/output pins. The initial probe
used rapid tab clicks; the contrast reproduction navigates directly to each
status URL instead, without claiming the initial probe passed. Current-candidate
pairing and CI must retain their own subsequent evidence; earlier results are
not silently rebound to a different build. No real funds/signatures/broadcast,
native-device/certificate changes, main merge, deployment or store upload.

## Persistent wallet owner and CI regression repairs — 2026-09-30

The application now has one persistent WalletProvider. Lazy Cosmos Kit code
publishes a memoized, chain-tagged snapshot through a headless sibling instead
of replacing the application tree. Delayed loading preserves the same Connect
dialog/focus and pending Burrito approval. Failure only resets mobile-owned
work, and a chain change cancels an unstarted mobile handoff. SDK hook automatic
connection is disabled; explicit connection and read-only hydration stay with
the controller. Desktop-only transaction feedback retains its previous
explicit-dismiss behavior. No CSS, brand asset, chain/fee or API contract changed.

Source baseline is `9cb9a1783f6f10c680caa5ccd9d87cd012c72298`, which already
upgraded the Axios lock to 1.20.0. Its GitHub run `36761711734` passed dependency
audit/build but failed four dialog-surface checks and one lazy-runtime wallet
test. The dialog checks measured Connect's unpainted header instead of its
painted card. They now measure each component's actual surface without dropping
color or viewport assertions; contrast checks await finite theme transitions.

Final local validation uses an independent source/dependency copy, scrubbed
environment, empty env directories and the normal in-copy Vite cache:

- Lint, both TypeScript projects, 265 unit tests/42 files, wallet specs, market
  asset identities, production build and unchanged bundle budgets pass.
- Fresh production dependency audit: 12 reviewed low, 0 moderate/high/critical.
- Controlled-provider wallet cases: 54 pass, 2 desktop-only skips. The final
  complete offline dev suite: 133 pass, 3 intentional desktop skips / 136.
- Production assets: 88/88 wallet and light/dark quality cases pass. Tests
  requiring a Vite source-module interception are excluded from this production
  run and covered in the dev suite, not counted as production passes.
- Initial JS 440.0 KiB / 145.5 KiB gzip (150 KiB gzip budget); lazy wallet
  closure 1021.4 KiB gzip (1025 KiB budget). Existing annotation, vm-browserify
  eval and large-chunk build warnings remain.
- Windows Playwright, 1440x900 and 390x844; Browser plugin unavailable. Local
  static JSON/assets and explicit fixtures allowed; other HTTP/WebSockets
  blocked. Zero uncaught page errors. Recorded console samples contain offline
  asset/preload failures, intentionally aborted module failures, blocked Vite
  HMR and an SDK deprecation warning; samples cap at 250 messages/test. This is
  not online-service health, installed-extension or native-wallet acceptance.

Failures are retained: pre-fix delayed-load tests reproduce 3/4 failures. The
first candidate run has 50 pass/3 fail/1 skip because two new fixture oracles
incorrectly approved an already-rejected synthetic request and expected the
extension-only network lock for mobile. They were corrected, with an additional
mobile chain-cancellation case. Initial broader offline runs have 129 pass/
4 fail/3 skip and production 84 pass/4 fail: the harness blocked local market
JSON and contrast sampling raced theme transitions. Final passes above use
the corrected harness and unchanged contrast threshold. A first direct-node
audit invocation failed on Windows npm.cmd launching; the normal npm CLI
environment resolves this without changing the repository's audit policy.

Raw logs, screenshots, source/output hashes and harnesses are in the external
`burrito-runtime-lifecycle-9068d5046f3143faa4c66edde1ce59cb` evidence collection.
Runtime candidate `4e894ffcc70f3cd1ed3d6824ccb352a5bcb685b9` passed the existing
public-repository [Frontend run 36766611890](https://github.com/BurritoLabs/burrito-web-app/actions/runs/36766611890)
at 2026-09-30 19:40 UTC: fresh npm ci, lint, 265 unit tests, production audit,
build, unchanged bundle budgets and 133 browser cases (3 intentional skips).
The npm ci informational full-tree audit still reports 17 low, 5 moderate and
5 high findings, including development dependencies. The production-only gate
reports 12 low and no elevated findings; this is not an all-dependency clearance.
Private runner labels/budgets and deployment workflows are unchanged.

A separate final production visual probe passed desktop 1440x900 and mobile
390x844 in both themes, including page identity, nonblank content, absence of an
error overlay, dialog bounds, initial focus, Escape and trigger-focus return.
It used no injected provider and records zero page errors/unexpected console
entries, plus 16 expected blocked-network errors. Full-suite console sampling
limits above still apply and are not superseded by this four-surface probe.

Persistent local evidence is `C:/Users/fengz/.codex/artifacts/burrito-wallet/runtime-lifecycle-20260930/evidence.zip`:
556 entries, 17,774,223 bytes, SHA256
`d4ca849e7ea3501d2ff7cba9fc60e349810addaa54e884d86d504a09f8fc8a0f`.
Every archived file was read back and matched to its source SHA256; the package
includes failed attempts, final runs, CI status/log and exact source/output pins.
412 non-documentation files match the runtime commit after Git line-ending and
disposable test-import normalization. The 156 built outputs use a local QA
release label and are not a deployed build. This follow-up note changes no runtime.

Genuine WalletConnect pairing/return/restoration, exact installed-extension
pairing of this new build, native iOS/Android acceptance and original release
gates remain open. No actual signature/broadcast, real funds, device/certificate
changes, production deployment, main merge or store submission occurred.

## Independent Keplr identity and mobile handoff isolation — 2026-09-30

Runtime `ed6fa7bc38d7a8df029dff05aa8aaee8b990e81a` includes `4d5bda3`'s
shared provider identity check across WalletBoot, WalletProvider and adapters.
Burrito's named/versioned Keplr compatibility object is no longer advertised or
used as a separate Keplr installation. A desktop connector cannot use a cached
runtime to bypass that check or borrow Burrito's global signer helpers.
Independent Keplr interfaces and their legacy helpers remain supported.
Keplr Mobile no longer falls back to a desktop account/signer when its runtime
is absent; a legitimate pending mobile handoff still returns without an account.
No extension API, CSS, brand asset, dependency or audit baseline changed.

Regression evidence distinguishes fixtures from actual installed extensions:

- Initial alias tests: 6 failures / 8 cases; mobile-fallback follow-up: 2 failures
  / 13 cases. Console result summaries are retained, not claimed as raw logs.
  Final identity tests: 13/13; full Vitest suite: 265/265 across 42 files.
- Existing desktop/narrow-screen wallet suites: 42/42 on an isolated Vite dev
  server. Includes the actual lazy controller with a synthetic Burrito alias,
  stale Keplr restore, independent-provider coexistence and mobile handoff
  boundaries. Provider state/decisions here are fixtures, not real Keplr QA.
- Actual unchanged `007bfa8` Burrito extension plus final local Web production
  assets: 205/205 assertions (including provenance, not 205 distinct features).
  Covers Classic/Terra grants, cancellation, refresh, lock, explicit reconnect,
  revocation, address/QR UI and wallet A/B switching. Separate real-extension
  dialog probe: 27/27, including alias disabled, Burrito enabled, compatibility
  API still present and keyboard focus at both viewport widths.
- Final production build, both TypeScript checks, modified-file ESLint and
  existing bundle budgets pass. Wallet runtime closure is 1024.0 KiB gzip
  against 1025 KiB; initial JS 426.7 KiB / 141.8 KiB gzip. Existing annotation,
  vm-browserify eval and large-chunk warnings remain.

Browser plugin unavailable: existing Playwright 1.62.1 / Windows Chromium
151.0.7922.34; 1440x900 and 390x844. Real-extension tests serve local static
assets at the isolated browser's app origin and block other HTTP/WebSockets.
The final pairing records 0 page errors, 0 unexpected console errors and 0
external responses; 191 reads/20 writes blocked, 151 expected network errors,
59 warnings (20 preload, 39 unclassified). This is not live-data validation.
No actual signature, broadcast, secrets captured or funded wallet; final QA
wallets locked/disconnected, four persistent profiles retained and no matching
Chrome processes after closure. The approval screenshot is a 1440x900 viewport,
not physical popup geometry. No native-mobile or new optical-ink claim.

Evidence: `artifacts/web-provider-identity-20260930/`. Final pairing report
`final/run-UtMkxo/acceptance.json` SHA-256
`b323d2ac54ef8e29b879f61f5a206f7807ec20f5c0f47b2426b8478928b1e452`;
dialog report `final/focus-u4axjS/acceptance.json` SHA-256
`6c1cd6567c7c9d5c5b9410df01faa9c7094420daa90ec0e194279176da651ff4`.
Complete ZIP has 362 individually hash-verified entries, SHA-256
`85e56394663423ff2031d6d1490fbfc4b75f44ea77c275b7f95596437d223f89`.
Source/output pins cover 316 Web files/156 outputs and the unchanged complete
extension ZIP. Repository dist and unrelated untracked entries remain intact.

Remaining: genuine Keplr/Burrito extension injection-order coexistence, actual
WalletConnect mobile pairing/signing, deployed consumers and original release
gates. CI run 36757104617 for the preceding `b3749cc` passed install/lint/unit
tests but failed production dependency audit on newly reported Axios advisories;
its build/E2E were skipped, not passed. Lock remains Axios 1.19.0. Address the
upstream patched version and compatibility in a separate dependency change;
do not widen audit allowances or inherit an old green CI result.

## Current-extension pairing and connection-dialog keyboard fix — 2026-09-30

Runtime `c152eaa1ff1d35e86650d239ce7ebca99458b888` gives ConnectModal an
accessible name, focuses its dialog when opened, contains forward/reverse Tab,
closes with Escape and restores the triggering control. The keyboard listener
exists only while open; a stable callback ref avoids resubscribing/refocusing
when wallet state changes. No CSS, shared brand, provider/storage/signing logic
or dependencies changed. Escape closes the Web UI, not a pending wallet request.

The pre-fix production build reproduced all six keyboard/semantic failures at
both desktop and narrow viewports (6/18 checks passed). The unchanged probe
passes 18/18 after the fix; a separate real-extension probe passes 21/21,
including multiple enabled controls. Permanent keyboard tests pass on both
configured desktop and mobile projects. The full unit suite remains 252/252
across 41 files; modified-file ESLint, both TypeScript projects and existing
bundle budgets pass. Initial JS is 426.5 KiB / 141.8 KiB gzip; the existing
wallet runtime's static closure is 1023.9 KiB gzip, close to its 1025 KiB budget.
Existing Rollup annotation, vm-browserify eval and large-chunk warnings remain.

Two isolated real-extension runs, before and after this UI fix, each pass
197/197 assertions (including provenance checks, not 197 distinct features).
The authoritative post-fix run pairs this Web runtime with extension runtime
`007bfa80c51c5666d94edd604adf3624067b6d3e`, complete ZIP SHA-256
`d9fc83e73a83f8807abdf2df71c4edb83538bb161957be62abdbe6683526c22d`.

- Uses the actual production-mode local `/privacy` application and real
  extension, not injected provider/vault/worker state. Only local static assets
  are fulfilled at the isolated browser's `https://app.burrito.money` origin;
  all other HTTP/WebSockets are blocked. This is not the deployed WebApp.
- Covers cancellation, closing a pending panel with network switching still
  disabled, Classic-only permission, rejected Terra upgrade preserving Classic,
  both-chain permission, passive restoration, lock/unlock requiring explicit
  reconnect, extension revocation and Web disconnect across refresh.
- At 390x844, verifies the connected identity and separate address/QR close
  controls. Adding wallet B invalidates Web wallet A; switching back to A
  invalidates B, clears grants and requires new explicit access. Full public
  identities match; screenshots are masked and reports retain only digests.
- Wallets are fresh and unfunded, phrases counted only, passwords in memory;
  no signature, broadcast or real funds. Both pairing runs end locked and
  disconnected. All five dedicated persistent profiles are retained and have
  zero matching Chrome processes after normal closure.
- Existing Playwright 1.62.1 / Windows Chromium 151.0.7922.34, Browser plugin
  unavailable; 1440x900 and 390x844. Identity, meaningful content, no framework
  overlay and the interactions above pass. Post-fix actual pairing has zero
  uncaught/unexpected console errors or external responses, 191 blocked reads,
  20 blocked writes, 151 expected network-error messages and 60 warnings
  (20 unused-preload, 40 unclassified). This is not error-free online-data QA.
- Pre/post hashes match 315 Web sources, 156 outputs, 109 extension sources,
  40 extension outputs and the complete ZIP. Builds used existing dependencies,
  scrubbed environment and empty env directories; repository `dist` and the
  four unrelated untracked entries were preserved. No fresh install/audit,
  Linux CI, physical toolbar, mobile-native, QR payload decoding or optical-ink
  certification is implied. The approval screenshot uses a 1440x900 viewport.

The expanded controlled-provider suite has **26 passing production-preview
cases**, including Escape while approval remains pending. Two existing tests
explicitly await `/src/app/wallet/WalletRuntimeProvider.tsx`, so running them
against production assets caused two harness-environment timeouts. Original
logs and error contexts remain. Both subsequently pass against an isolated
Vite development server with their original oracles/timeouts. This is 26 + 2
environment-appropriate passes, not an erased failure or one all-green run.

Evidence collection `artifacts/web-current-pairing-20260930/`:

- Post-fix `fix/run-09HiPS/acceptance.json`: SHA-256
  `64ea6ebf95095a7188569f800a856359df6400376939dbc968ba9e31ee8d64a9`.
- Real-extension focus `focus-CnTIZ3/acceptance.json`: SHA-256
  `9396ab1772718f570a6679af246eb0044935c787137dbe7671e56dccc77013c5`.
- Complete evidence ZIP (368 entries individually hash-verified), including
  both builds, baseline failures, helpers and images: SHA-256
  `85202c815f03f332ba69b4cc27fd84e89623222694b3c0b7dc6ee316f05420fe`.

**Next confirmed issue:** with only Burrito installed, the Web selector also
enables a row labelled Keplr. The extension intentionally supplies its named
compatibility provider as `window.keplr` only when that global is absent, while
Web's two desktop-provider checks accept any truthy `window.keplr`. The fresh
real-extension focus screenshots expose this misleading identity. Distinguish
that alias from an independently installed Keplr without removing compatibility
from the extension; verify genuine Keplr coexistence and both Web controllers.
The explicit Burrito-flow passes above do not close this separate identity gate.

Publication, live balances/transactions, complete screen-reader/contrast tests,
other wallets/devices, current CI and original release gates remain separate.

## Wallet privacy and exact-extension pairing — 2026-09-30

- Runtime source `d16855789e2d48b5527706467dfd2270a5e4f05c` clarifies the
  local privacy draft: encrypted storage versus local secret processing,
  extension theme storage, asset identifiers in price queries, pre-signature
  simulation, Finder navigation/cookie boundaries and deletion limits.
  Mobile removal deletes its protected wallet secret, not WebView storage;
  uninstalling is not promised to remove every secure-storage record. Saved
  phrase reveal is described only for the extension, not as a mobile feature.
- Added accessible names to the address-dialog and QR close buttons. No
  routes, brand/CSS, wallet storage keys, grants, transaction construction or
  signing behavior changed. No new dependency or production deployment.
- Local checks: 252 unit tests / 41 files, app typecheck, modified-file ESLint,
  and 28 desktop/mobile privacy/provider-fixture browser tests pass. The fixture
  tests are not installed-extension acceptance; the new negative-wording
  assertions were also rerun separately on desktop and mobile.
- Built production-mode assets into a new external evidence directory. The
  existing repository `dist`, four unrelated untracked entries, extension
  `.output` and frozen extension ZIP were preserved. Build warnings remain for
  the existing Rollup annotation, vm-browserify eval and large chunks. This was
  not a fresh dependency installation or independent security review.

### Actual installed extension + local static Web build

The flow is local `/privacy` -> explicit Burrito Wallet Extension -> Cancel or
approve the requested network -> reload/switch/lock/revoke/disconnect. Existing
Playwright 1.62.1/Chromium 151.0.7922.34 was used because Browser plugin is
unavailable. A fresh owned offline profile loaded the unchanged frozen
extension `84d11b0`, ZIP SHA-256
`9c6cc71ccceb3e0f455a7af5cd9c3f8815ec8a5b53c6a3a3dcf85063514f07a4`.
Normal UI created a new unfunded 24-word wallet; recovery words were counted,
not read or retained. Password was random and in-memory only.

Within this isolated browser only, `https://app.burrito.money/privacy` and the
build's static assets were fulfilled from the unmodified local output. All
other network requests were blocked; no wallet/provider, worker or chain data
was injected. This is **local consumer pairing, not the deployed WebApp**.
The local `index.html` SHA-256 is
`0ddef3e22ab3448b57de80372c4e2036f1f499f80c6270e8516a5bf722bbbbcd`.

The final run passes **211 assertions**, including **84 extension package/hash
checks** and **25 served-Web-file hash checks**, not 211 distinct features:

- First-connection cancellation grants nothing; closing the Web panel leaves
  the extension request open and keeps network switching disabled.
- Classic approval grants only `columbus-5`; refresh restores without a prompt.
  Switching to ungranted Terra does not open a prompt. Cancelling the explicit
  Terra request retains Classic; a later approval adds `phoenix-1`.
- Reviews disclose the requested chain and full matching public identity.
  Chain IDs are checked independently because both chains can share an address.
- Lock invalidates the Web account but preserves grants. Reload and unlock do
  not silently reconnect. Explicit reconnect reuses the existing grant without
  another review. Extension revocation and Web disconnect clear site access and
  remain disconnected after reload. No signing or broadcast occurred.
- Address and QR views show the correct identity and both named close controls
  operate independently. Privacy page identity, meaningful content, absence of
  framework overlay and mobile horizontal-overflow checks pass.

Console scope: zero uncaught page errors and zero unexpected console errors;
90 expected network-failure console messages, 18 warnings, 84 blocked reads,
14 blocked writes and zero external responses. Warning text was not classified.
This is not an error-free online-data run. No natural worker-idle, real chain
data, signature execution, native-mobile or physical-toolbar acceptance is
implied. Connection checks run at desktop size; privacy screenshots cover
1440x900 and 390x844. The approval image uses the browser context's 1440x900
viewport, not a measured native popup size.

Six masked screenshots were visually inspected. Some ordinary title-bearing
controls are masked along with public account text; those blocks are evidence
redaction, not UI defects. The mobile services image shows the section heading
and preceding content, not every newly added paragraph. DOM assertions cover
the complete wording. All three owned contexts closed and profiles are retained.

The first two runs are retained as **helper failures**, not product failures or
complete passes: the first used `Unlock wallet` instead of actual `Unlock`;
the second incorrectly expected another review for an existing grant. Their
partial 117/120 assertions are not added to the final 211. Original helpers and
failure reports are preserved beside the corrected helper.

Managed evidence: Web collection `artifacts/privacy-web-20260930/`, final
`pairing-SvpE0w/acceptance.json`, SHA-256
`a4124561a452f288c2e361b96226ae277ea495b4544700bcc5cb88ef4bb6f347`.
The helpers, three attempt reports, six final images, build index and Vite
manifest are retained. This result does not supersede the separate live-site
observation: deployed `/assets/index-CtXY4JAH.js` lacked the explicit connector
and showed the August 6 policy. Production publication and owner confirmation
of actual recipient practices remain separate gates, as do current-commit CI,
other DApp consumers, mobile-device/authentication and independent review.

## Baseline

- `npm run build`: passed before refactor. Vite reported existing dependency/chunk-size warnings only.
- `npm run lint`: initially failed on a pre-existing `Wallet.tsx` hook dependency warning. The dependency was narrowed to `accountAddress` without changing behavior, then lint passed.

## Files Touched

- `src/app/config/chainConfig.ts`
- `src/app/config/walletConfig.ts`
- `src/app/config/swapConfig.ts`
- `src/app/config/launchpadConfig.ts`
- `src/app/config/externalServices.ts`
- `src/app/contract/contractHelpers.ts`
- `src/app/dashboard/dashboardFormat.ts`
- `src/app/utils/assetIdentity.ts`
- `src/app/utils/dexDisplay.ts`
- `src/app/utils/numberDisplay.ts`
- `src/app/utils/cjsRegistry.ts`
- `src/app/swap/amount.ts`
- `src/app/history/historyFormat.ts`
- `src/app/governance/proposalFormat.ts`
- `src/app/governance/governanceList.ts`
- `src/app/chain.ts`
- `src/app/wallet/cosmosKit.ts`
- `src/app/wallet/WalletPanelActions.tsx`
- `src/app/wallet/WalletPanelAssetList.tsx`
- `src/app/wallet/WalletPanelDetails.tsx`
- `src/app/wallet/WalletPanelIcons.tsx`
- `src/app/wallet/walletPanelUtils.ts`
- `src/app/data/classic.ts`
- `src/app/data/dexPrices.ts`
- `src/app/data/market.ts`
- `src/app/data/terraAssets.ts`
- `src/app/utils/assetIcons.ts`
- `src/app/launchpad/cw20.ts`
- `src/app/launchpad/locker.ts`
- `src/app/launchpad/pageModel.ts`
- `src/app/launchpad/registry.ts`
- `src/app/market/pairChart.ts`
- `src/app/feedback/AppErrorBoundary.tsx`
- `src/app/feedback/DataErrorCard.tsx`
- `src/app/feedback/DataErrorCard.module.css`
- `src/main.tsx`
- `src/pages/Contract.tsx`
- `src/pages/contract/ContractLinks.tsx`
- `src/pages/contract/ContractPage.tsx`
- `src/pages/Dashboard.tsx`
- `src/pages/dashboard/DashboardPage.tsx`
- `src/pages/dashboard/DashboardMetricCard.tsx`
- `src/pages/History.tsx`
- `src/pages/history/HistoryPage.tsx`
- `src/pages/Launchpad.tsx`
- `src/pages/launchpad/LaunchCreateForm.tsx`
- `src/pages/launchpad/LaunchCreatePreview.tsx`
- `src/pages/launchpad/LaunchDistributionTool.tsx`
- `src/pages/launchpad/LaunchExplorePanel.tsx`
- `src/pages/launchpad/LaunchManageOverview.tsx`
- `src/pages/launchpad/LaunchpadTabs.tsx`
- `src/pages/launchpad/LaunchTokenLogo.tsx`
- `src/pages/launchpad/LaunchpadPage.tsx`
- `src/pages/Market.tsx`
- `src/pages/market/MarketPage.tsx`
- `src/pages/market/MarketPairAssetIcon.tsx`
- `src/pages/market/MarketPairChartPanel.tsx`
- `src/pages/market/MarketRecentTrades.tsx`
- `src/pages/MarketPairDetails.tsx`
- `src/pages/market/MarketPairDetailsPage.tsx`
- `src/pages/NotFound.tsx`
- `src/pages/system/NotFoundPage.tsx`
- `src/pages/ProposalDetails.tsx`
- `src/pages/governance/ProposalDetailsPage.tsx`
- `src/pages/Governance.tsx`
- `src/pages/governance/GovernancePage.tsx`
- `src/pages/governance/GovernanceProposalCard.tsx`
- `src/pages/governance/ProposalDepositModal.tsx`
- `src/pages/governance/ProposalDepositSection.tsx`
- `src/pages/governance/ProposalDetailIntro.tsx`
- `src/pages/governance/ProposalTallyProcedure.tsx`
- `src/pages/governance/ProposalPrimaryAction.tsx`
- `src/pages/governance/ProposalVoteModal.tsx`
- `src/pages/governance/ProposalVotesPanel.tsx`
- `src/pages/governance/ProposalSummaryValue.tsx`
- `src/pages/governance/ProposalVoteFlag.tsx`
- `src/pages/ProposalNew.tsx`
- `src/pages/governance/ProposalNewPage.tsx`
- `src/app/stake/keybasePictures.ts`
- `src/app/stake/stakeFormat.ts`
- `src/app/stake/stakeTx.ts`
- `src/app/stake/withdrawTx.ts`
- `src/pages/Stake.tsx`
- `src/pages/stake/StakePage.tsx`
- `src/pages/stake/StakeValidatorRow.tsx`
- `src/pages/StakeManageModal.tsx`
- `src/pages/stake/StakeManageModal.tsx`
- `src/pages/Swap.tsx`
- `src/pages/swap/SwapPage.tsx`
- `src/pages/WithdrawRewards.tsx`
- `src/pages/stake/WithdrawRewardsPage.tsx`
- `src/pages/WithdrawCommission.tsx`
- `src/pages/stake/WithdrawCommissionPage.tsx`
- `src/pages/Wallet.tsx`
- `src/pages/wallet/WalletPage.tsx`
- `src/pages/wallet/WalletAssetSections.tsx`
- `src/pages/components/SwapPanel.tsx`
- `src/pages/components/swap/SwapAssetIcon.tsx`
- `src/pages/components/swap/SwapAssetPickerModal.tsx`
- `README.md`
- `docs/testing-checklist.md`
- `docs/maintenance-boundaries.md`

## Behavior Preservation Notes

- Routes were not changed.
- Wallet connector defaults were preserved.
- Swap transaction message construction was not changed.
- Swap platform fee default remained `20` bps.
- Swap platform fee recipient default remained `terra16x9dcx9pm9j8ykl0td4hptwule706ysjeskflu`.
- Launchpad creation fee remained `30,000 LUNC`.
- Launchpad registry and LP locker features still disable themselves when the corresponding environment address is missing.
- External service URLs were moved into a typed config module without changing values.
- The global error boundary only catches unhandled React render errors. Existing transaction error handling remains local to the existing transaction status flows.

## Risky Areas Intentionally Not Changed

- Market sorting, filtering, charting, recent-trade parsing, and asset resolution logic.
- Swap quote routing, pair lookup, slippage math, fee math, wallet signing, and broadcast behavior.
- Stake delegate/redelegate/undelegate transaction behavior.
- Governance vote/deposit transaction behavior and vote tally math.
- Launchpad business flow and contract message shape.

## Refactor Summary

- Centralized chain, wallet, swap, launchpad, and external-service config into `src/app/config`.
- Added safe optional environment overrides for swap platform fee values while keeping production defaults.
- Added a production-safe WalletConnect fallback warning helper without requiring new environment variables.
- Extracted duplicated pure helpers for asset identity, DEX labels, compact USD formatting, and CommonJS registry parsing.
- Moved the Market page implementation behind a thin `src/pages/Market.tsx` wrapper without changing route behavior.
- Moved the Market pair detail implementation behind a thin `src/pages/MarketPairDetails.tsx` wrapper without changing route behavior.
- Moved the Proposal details implementation behind a thin `src/pages/ProposalDetails.tsx` wrapper without changing governance route behavior.
- Moved the Launchpad implementation behind a thin `src/pages/Launchpad.tsx` wrapper without changing launchpad route behavior.
- Extracted Launchpad page model helpers for tabs, filters, local draft storage, display formatting, URL validation, distribution parsing, and recovered registry records without changing the launchpad flow or message payloads.
- Moved the Launchpad create form into a local component without changing input normalization, validation hints, fee display, or create button behavior.
- Moved the Launchpad create preview card into a local component file without changing displayed values, links, or readiness behavior.
- Moved the Launchpad CW20 distribution form into a local component without changing transfer preview parsing, validation messages, submit handler, Finder links, or wallet-ready button behavior.
- Moved the Launchpad Explore search/filter/detail/card rendering into a local component without changing filter values, links, copy behavior, or card selection behavior.
- Moved the Launchpad Manage overview, import, readiness, summary, and tool navigation rendering into a local component without changing owner selection, sync/import handlers, copy actions, or active tool behavior.
- Moved the Launchpad tab bar into a local component without changing tab IDs, query behavior, or labels.
- Moved the Launchpad token logo renderer into a local component file without changing image fallback order or CSS classes.
- Moved Stake and StakeManageModal implementations behind thin wrappers without changing staking transaction behavior.
- Extracted Stake validator identity/cache helpers, bigint/percent helpers, donut segment calculation, and validator-row rendering while preserving query keys, sorting behavior, Keybase cache keys, Finder links, and Manage Stake opening behavior.
- Extracted StakeManageModal micro-amount conversion and staking fee/gas constants into a stake transaction helper while preserving the exact fallback gas values, gas price, delegate buffer, gas adjustment, and sign/broadcast message construction.
- Extracted withdraw rewards/commission fee and gas constants into a shared withdraw transaction helper while preserving the exact gas defaults, gas price, simulation fallback multiplier, fee denom behavior, and distribution message construction.
- Moved the Swap page shell behind a thin wrapper without changing SwapPanel quote or transaction behavior.
- Moved the Contract tool implementation behind a thin `src/pages/Contract.tsx` wrapper without changing contract transaction behavior.
- Moved History, Governance, and ProposalNew implementations behind thin wrappers without changing route or transaction behavior.
- Moved Dashboard, Wallet, WithdrawRewards, and WithdrawCommission implementations behind thin wrappers without changing route or transaction behavior.
- Extracted Wallet coin/token section rendering into a wallet page component while preserving wallet asset query usage, hide-low-balance behavior, retry query keys, and Buy/Send/Swap navigation handlers.
- Extracted Market pair detail chart timeframe constants, axis/tooltip formatting, trade formatting, and chart event time parsing into a pure market helper while preserving candle generation, chart options, selected timeframes, and displayed values.
- Extracted Market pair detail asset icon rendering and recent-trades table rendering into local presentation components while preserving icon fallback order, Finder links, price display, table rows, empty/loading states, and load-more behavior.
- Extracted Market pair detail chart shell into a local presentation component while preserving the existing chart refs, OHLC display, loading/empty states, tooltip-driven chart effect, and timeframe aria label behavior.
- Extracted WalletPanel send amount parsing, recent-recipient storage key, address truncation, Terra address validation, fallback send gas constants, and JSON byte encoding into a pure wallet helper while preserving existing localStorage keys, address display, amount conversion, and send transaction payloads.
- Moved WalletPanel SVG icon definitions into a wallet icon component file without changing rendered SVG paths, button behavior, or class names.
- Extracted WalletPanel portfolio/asset detail summary and bottom action footer into pure presentation components while preserving existing handlers, labels, disabled states, and wallet/send/receive view behavior.
- Extracted WalletPanel asset list and selected-asset chain summary into pure presentation components while preserving the existing Manage, Retry balances, asset selection, icon fallback, price, amount, and 24h change rendering.
- Moved the NotFound page behind a thin wrapper without changing fallback route behavior.
- Extracted Dashboard range config, mobile-defer detection helper, and value/delta formatting helpers into `src/app/dashboard/dashboardFormat.ts` while preserving query keys, refresh intervals, range labels, and dashboard card rendering.
- Extracted Dashboard metric card and skeleton rendering into a local component while preserving the existing metric class names, delta icon logic, and section ordering.
- Extracted Contract tool default JSON snippets, micro-amount conversion, JSON object validation, and event attribute lookup into `src/app/contract/contractHelpers.ts` without changing upload, instantiate, execute, migrate, or admin transaction message construction.
- Extracted Contract search icon and Finder address link rendering into a local component file while preserving existing links, icon SVG paths, and CSS classes.
- Extracted SwapPanel amount parsing/formatting helpers without changing quote or transaction construction.
- Extracted SwapPanel token icon rendering and token picker modal rendering into pure UI components while preserving asset fallback behavior, search text, selected-state checks, balance display, and pick/close handlers.
- Extracted ProposalDetails pure formatting/parsing helpers without changing vote/deposit queries, signing, retry, or broadcast behavior.
- Extracted ProposalDetails summary value rendering and vote progress flag into local governance components without changing tally math, displayed values, or vote/deposit transaction behavior.
- Extracted ProposalDetails vote and deposit modal rendering into local governance components while keeping the original submit handlers, validation states, button labels, and transaction behavior in the page orchestrator.
- Extracted ProposalDetails top summary/header and tally procedure rendering into local governance components without changing proposal labels, links, or tally threshold display.
- Extracted ProposalDetails primary action button into a local governance component without changing voting/deposit modal routing, disabled state, or button labels.
- Extracted ProposalDetails deposit progress/list section into a local governance component while preserving deposit progress math, list formatting, and modal opening behavior.
- Extracted ProposalDetails votes summary, progress bar, and validator vote list rendering into a local governance component while preserving filter toggles, vote colors, tx links, and load-more behavior.
- Extracted Governance proposal grouping/duration/math helpers and the live-tally proposal card into dedicated governance files while preserving proposal tab behavior, query keys, refetch intervals, detail navigation state, and deposit action state.
- Extracted History pure formatting, transaction-log normalization, canonical-message parsing, timestamp formatting, sign-mode detection, and contract-candidate collection into `src/app/history/historyFormat.ts` while preserving history query keys, retry behavior, rendered messages, and card layout.
- Added a global React error boundary with a minimal reload fallback.
- Added production README, manual testing checklist, and maintenance boundary notes for safe future refactors.

## Final Verification

- `npm run build`: passed after final edits. Existing Vite warnings remain limited to dependency eval/PURE comments and large chunks.
- `npm run lint`: passed after final edits.
- `npx tsc -b`: passed after final edits.

## Brand And Metadata Refresh

- Replaced the single-chain social preview with a deterministic dual-chain asset.
- Added route-aware page titles, descriptions, canonical URLs, and social metadata.
- Added a web app manifest, sitemap, theme metadata, and sitemap discovery in robots.txt.
- Replaced the retired Twitter bird with the current X mark.
- Added a 192px runtime brand icon so small UI placements no longer load the 1024px source asset.
- Corrected the mobile testing checklist to use the real `/gov` route.
- Isolated Playwright mobile checks on port `4173` so an existing local `5173` session cannot produce false failures.
- Wallet, transaction, chain, market, swap, staking, governance, and launchpad behavior were not changed.

## Wallet Reliability And Runtime Performance

- Replaced the full Cosmos Kit React package with `@cosmos-kit/react-lite` while preserving the existing Keplr desktop and mobile connectors.
- Deferred the signing client and transaction protobuf runtime until a transaction client is requested.
- Serialized broadcasts per chain and wallet address so two actions cannot race the same account sequence.
- Re-checks the signer address immediately before wallet approval and stops safely if the active wallet account changed.
- Added transaction duration, release, chain ID, online state, and page visibility to copied diagnostics; remote diagnostics continue to omit wallet addresses and raw signatures.
- Added desktop fallback transaction diagnostics so desktop and mobile failures follow the same classification path.
- Disabled background-tab query intervals and retained reconnect refreshes.
- Added browser-native offscreen rendering containment to the Market, Stake, and Governance long lists.
- Added raw, gzip, wallet-runtime dependency-chain, and signing-client reachability checks to the bundle budget.
- The optimized build keeps initial JavaScript at about 110 KiB and the wallet runtime static dependency chain below 1 MiB gzip.

## Extension Integration Reliability — 2026-09-08

- Integrated the current main-branch theme, asset-logo fallback, and CW20 gas-fallback fixes into the wallet integration branch without reverting the existing extension connector.
- Updated `burritoExtensionWallet.ts` to accept the extension's optional boolean `messageSigning` capability. The previous exact-key check rejected the actual extension response even though older test fixtures passed.
- Added extension session invalidation for lock, account changes, and revoked site access. Cached signers and late connection/signature responses cannot survive a disconnected or replaced session; a fresh user connection is required.
- Updated both `WalletBoot.tsx` and `WalletProvider.tsx` so the rendered account and stored auto-connect state follow extension invalidation events, with balanced React event-listener cleanup.
- Added connection-attempt ownership in both providers: late failures and slow disconnects cannot replace newer sessions, and an invalidated lazy adapter load cannot start a new wallet approval.
- Added adapter and desktop/mobile browser regressions for invalidation, explicit reconnection, and refresh without automatic reconnection. Browser fixtures and real compiled MV3 integration were both used, since fixtures alone had missed capability drift.
- Preserved the public routes, storage key names, transaction message construction, community/platform fee policy, brand assets, and typography.
- Validation artifacts and the production build were written outside the repository. Tracked `dist` deployment artifacts are not included in this source change.
- No store upload, real-wallet signing, transaction broadcast, production deployment, or production wallet-data changes were performed.
- Checks include 160 unit tests, TypeScript, ESLint, the bundle budget, six desktop/mobile session-race checks, and real compiled MV3-to-WebApp connection/lock/unlock/revocation. One full-suite Keplr Mobile handoff timed out; three targeted repeats on both the updated and isolated original provider code passed, so that intermittent result remains recorded rather than hidden by a relaxed assertion.

## Shared brand geometry (2026-09-08)

- Replaced the private BrandLogo rendering with @burritolabs/ui; the current brand contract is v0.3.1 pinned to 39e3914427310ab1c8412620b58b8512550cc165.
- All primary brand rows now use a 24px mark at 16px top/leading insets in a 56px row, with platform safe-area padding applied first. The shared bundled Montserrat font uses 20px type, -1px tracking for the Burrito word and product suffix, and the shared optical baseline correction.
- At widths up to 420px, network and wallet controls use a second row to preserve the full wordmark and readable buttons. Menu branding retains the same first-row geometry.
- The production release is isolated from source 6e2f6f817b7d; unrelated wallet integration branch changes are excluded. Navigation, signing, balances, quotes, and transaction behavior are unchanged.
- Validation: lint, TypeScript and production build; rendered geometry at 1440/768/390/320; mobile menu open, brand return-home and close checks.

## Isolated Market release preparation — 2026-10-09

- The release candidate is isolated at `C:/Users/fengz/.codex/worktrees/market-price-release-20261009/burrito-web-app`, based on `d4aca240caca7387695f712b20ff54cb3ce97d2b`. The original development checkout, including uncommitted privacy/diagnostics and Launchpad work, was preserved; those unrelated edits are not included in this candidate.
- The catalogue is copied exactly from `origin/main` at `2a89988ccc8bc040d9b91f0367419ce9c07e76ad`: 4,084 rows, generated `2026-10-09T06:18:10.111Z`, Git blob `98b394dd0cdbfa6e38b51021d11feefc4e46c088`. Candidate HEAD and remote main diverge by 40/84 commits; remote-only net changes are confined to this JSON file. Copying that file does not merge the histories or authorize a force push. Pool filtering can show fewer rows than the complete catalogue.
- The matching API candidate is `C:/Users/fengz/Documents/burrito-api-market-release-20261009`, branch `codex/market-index-release-20261009`, based on the reviewed integrated `c9ab25b84e52cf11b6fb08f6964f66739c8b3931`. This preserves Studio Cloud/realtime/dependency work. Do not deploy the dirty root API checkout.
- This candidate supersedes the earlier prototype's stale-200 backend behavior: expired server prices are never returned as a successful fallback. All-provider failure remains 503 with `no-store` and `Retry-After`; successful responses add original `_meta.asOf`. CoinGecko's exponential 429 backoff and strict retry-date validation are preserved, including while CoinPaprika succeeds. CoinPaprika 429/5xx retry hints independently cool down only the affected asset. Request and body reads use two-second provider deadlines; fallback assets run in parallel.
- Keplr policy is explicitly user-approved: retain automatic restoration, accepting that Keplr may show its unlock/approval window. Manual Web Disconnect must suppress restoration. This does not waive the genuine-Keplr lock/revocation stale-account gate or permit automatic signing. No wallet implementation files were changed in this candidate.
- Added desktop/mobile price-status browser regressions for unavailable -> Retry -> fresh without reload, original cache timestamps, and five-minute mounted expiry. Mocked local proxy paths cannot leak to upstream providers; non-read requests are blocked. Also fixed singular search/filter counts (`1 pool`, `1 Astroport pool`).
- Fresh Web `npm ci` succeeds with the pinned lockfile. The initial shared-dependency-junction browser attempt was stopped because Vite blocked the shared brand font; it is not a passing QA result. After independent installation: 341 unit tests, lint, wallet-spec checks, asset checks, audit gate, TypeScript/build and bundle budgets pass. Full browser run: 181 passed, three conditional skips, zero failures; after the final singular-count change, all four affected desktop/mobile price/search checks pass again. Initial JS is 146.5 KiB gzip; wallet runtime static load is 1022.4 KiB gzip, close to the existing 1025 KiB budget.
- API fresh installation, full 20-script test pipeline/config validation and audit pass (zero findings); the original 41 price-contract scenarios remain. A real stalled-body abort is tested with an independent four-second watchdog. Web audit remains 12 low, zero moderate/high/critical; existing peer/deprecation and bundle warnings are not represented as fixed.
- Compiled Web + actual compiled API route integration uses in-memory SQLite and wholly mocked upstreams. It verifies 503/no-store recovery, original cache timestamps, full catalogue preservation, one allowlisted fixture pool, and real canvas rendering from test candles. Desktop 1440x1000/light and mobile 390x844/dark have no blank page, framework overlay, horizontal overflow or uncaught page exception; search, Retry, theme and chart Reset respond. Shared brand font renders 20px/650/-1px. Deliberately blocked upstream reads generate expected HTTP 503 console messages; the sole net::ERR_FAILED is the deliberately aborted `POST /v1/market/activate`. These are controlled failure tests, not proof of production provider availability or real trading history.
- Logs, screenshots, builds and candidate fingerprints are under `C:/Users/fengz/.codex/artifacts/burrito-wallet/release-prep-20261009`; final Web artifact is `web-build-final/dist`. Tracked deployment `dist` is unchanged. Remaining gates: immutable candidate commit/CI, current production drift check, independently usable code+dependency rollback and exact API-only switch approval, genuine wallet acceptance, and post-deployment origin/public checks. Nothing was pushed, deployed, signed or uploaded to a store, and no paid service was added.

## Integrated privacy and recovery candidate — 2026-10-11

- Diagnosed Web, API, extension and mobile before selecting changes. The new
  `codex/web-integrated-readiness-20261011` branch starts at toolchain candidate
  `f49413042321e6ba93821be05387457a5b99b77b`; it retains the reviewed Market and
  dependency patches. The original dirty development checkout is unchanged.
- Integrated 24 previously separate privacy/diagnostics and Launchpad source/test
  files after a line-ending-normalized comparison. Default-off diagnostics,
  explicit opt-in, cross-tab withdrawal, storage-failure recovery and confirmed
  local diagnostic clearing are now in the same candidate as Market. Clearing
  diagnostic records does not remove wallets, preferences or uploaded reports.
- Copied transaction/runtime reports explain their contents, report clipboard
  failure honestly and ignore results belonging to an obsolete transaction or
  unmounted boundary. Launchpad rejects invalid Bech32 checksums, prefixes and
  unsupported address lengths without changing transaction amounts or fee policy.
- Reproduced a real recovery bug: hidden focus/pageshow/visibility events could
  issue an extra passive account read and consume the retry window. Such events
  now exit before refreshing connectors; visible retries respect pending state
  and the existing cooldown. Added deterministic held-read and locked/unauthorized
  regressions. Keplr's accepted auto-restore policy, explicit approval, manual
  disconnect, chain ownership and transaction construction remain unchanged.
- Diagnosed the baseline diagnostic-copy test failure as an import of a missing
  Vite dependency-cache file. The test-only TSX entry now uses standard imports
  transformed by Vite, with a regression rejecting hardcoded cache URLs. No test
  assertions were relaxed. The baseline 206-pass/1-fail/3-skip log is retained.
- Local verification: 409 unit tests; 215 browser checks passed, three conditional
  desktop skips (touch-only mobile flows); lint, type/build, wallet specs, 4,084-pair
  asset validation and unchanged bundle budgets passed. The final diagnostic
  fixture passed 48 checks across three repetitions and both viewports. Audit:
  production 12 low, full graph 17 low, zero moderate/high/critical reported.
  This is not an independent security audit or a zero-vulnerability claim.
- Initial JavaScript is 148.5 KiB gzip; lazy wallet static load is 1024.4 KiB gzip,
  close to its unchanged 1025 KiB limit. Production build/QA artifacts remain
  outside the tracked `dist`, under `project-diagnosis-20261011/web`.
- Matching API integration must include independent error storage and both-table
  30-day cleanup, not the dirty stale-price prototype. Table retention does not
  establish PM2/proxy/backup retention. Production prices/index remain separate
  deployment gates, as do genuine Keplr lock/revocation and native authentication.
  No main merge, production deployment, real signature/broadcast or store upload
  is part of this source candidate. Exact compiled UI evidence and CI are recorded
  separately; earlier candidate CI must not be credited to this revision.

### CI follow-up: initial foreground ordering

- The first Linux run of the integrated candidate passed 213 browser checks but
  failed the two new foreground retry cases (three conditional skips). Its
  earlier local 215-pass run was not sufficient to close recovery acceptance.
- Reproduced the missing retry deterministically by dispatching a foreground
  event immediately after the recovery listener is installed, before the initial
  restore's zero-delay timer. Before the follow-up patch all four desktop/mobile
  locked/unauthorized cases fail with only one account read: startup spent the
  15-second retry window despite not initiating a retry.
- Recovery now also requires the initial auto-connect attempt to have completed.
  A ref updated with the other committed wallet state prevents stale event
  closures without resubscribing listeners. The cooldown duration, strict call
  counts, original assertion timeout and explicit connection paths are unchanged.
- The exact deterministic reproductions passed three repetitions (12 cases)
  after the patch; one helper unit regression covers the not-yet-attempted gate.
  Full local/remote reruns are recorded separately for the final commit.

## Portrait page and Wallet clearance — 2026-11-21

- Carry forward the previously local Governance grid, card and tab fixes on
  top of current production source. Keep both forms of the right-edge Wallet
  handle, the opened drawer, and the brand header at their existing positions.
- Use equal gutters for the routed page area, with enough space on the right
  for the fixed handle even after scrolling. Market pair detail keeps the
  shared horizontal padding. Allow narrow staking cards, fallback Market
  token labels and long proposal titles, descriptions and URLs to reflow.
- Regress sampled 320–768 CSS px widths, including both sides of the 420px
  handle breakpoint, and check route content edges and midpoints independently
  of document scroll width. Exercise tab switching, expanded proposal details,
  the deposit dialog without funding, and drawer opening/closing.
- No change to wallet connectors, signing, proposal actions, transaction
  construction, or network/data sources. Keep intentional scrolling inside
  dense tables and market data strips.
