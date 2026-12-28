# iPhone browser login (first-party, read-only)

Only Burrito's own web app, only Terra Classic and Terra. This is not
WalletConnect and does not grant a signer, a broadcast channel, or a reusable
session. The app shows the hostname and chain and asks for explicit approval.
The signed ADR-036 message is reconstructed locally. Do not accept arbitrary
payloads, redirects or callback URLs.

1. Deploy the matching API before enabling the web entry. POST requests use
   /v1/wallet/pair/{start,inspect,approve,decline,result,cancel}. One API process
   must own all six operations. Tickets are held in memory for up to two
   minutes. Restarting the process expires pending logins. Do not log request
   bodies, PINs, QR values, proofs or response bodies.
2. Install a matching iOS build on a dedicated test device. Check cold and warm
   launches, scanner permissions, signing cancellation, account switch, expiry,
   and actual Safari return. External apps can register custom URL schemes;
   never include a PIN, browser secret, address or signing data in the URI.
3. The production build sets VITE_BURRITO_PHONE_LOGIN=1 in .env.production.
   Production checks require https://app.burrito.money. Local Playwright runs
   intercept the API on loopback; do not extend production CORS to test sites.
   Roll back by setting the flag to 0 and rebuilding. Pending codes expire on their own.

The browser retains its secret only for the active login attempt. Closing the
prompt cancels the attempt. Refreshing or changing chains requires a new
approval. Existing extension and Keplr sessions use their own connectors.

## Returning to Safari after a dropped response

When the API advertises `resultMode: "retry-once-v1"` in the start response,
the original tab sends a fresh, in-memory `deliveryId` only on result requests.
Never log it or include it in a deep link, QR code or browser storage.
If the API consumed a decision but the HTTP response was lost, the same tab
can recover that result once using the same credentials and delivery ID.
The API keeps the read-only decision in memory for at most 15 seconds after
the first terminal read and never beyond the original ticket deadline.
It cannot authorize a new operation. Older API/client pairs remain single-read.

Test both approval and refusal with the first completed result response dropped.
Verify one start, one decision, no second signature, and no stored credentials.
If recovery is unavailable, report an unconfirmed login; never assume success.
