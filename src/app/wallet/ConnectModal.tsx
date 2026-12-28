import { createPortal } from "react-dom"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import type { PhonePrompt } from "./phoneLogin"
import styles from "./ConnectModal.module.css"
import { useWallet } from "./WalletContext"
import {
  getWalletConnectorBadge,
  getWalletConnectorLabel
} from "./walletMeta"
import { useAppChain } from "../appChainContext"
import { getAddressExplorerUrl } from "../explorer"
import { preloadWalletRuntime } from "./walletRuntimeLoader"
import { CopyAddressButton } from "./ReceiveAddressControls"

type ConnectModalProps = {
  open: boolean
  onClose: () => void
}

const shortenAddress = (address: string) =>
  `${address.slice(0, 6)}...${address.slice(-4)}`

const PhoneLogin = ({ prompt, cancel }: { prompt?: PhonePrompt; cancel: () => void }) => {
  const { chain } = useAppChain()
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const [image, setImage] = useState<string>()
  const uri = prompt?.uri
  const [now, setNow] = useState(Date.now)
  const deadline = prompt?.expiresAt
  const remaining = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0
  useEffect(() => {
    if (!deadline) return
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 1000)
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [deadline])
  useEffect(() => {
    if (!uri || ios) return
    let active = true
    void import("qrcode").then(({ default: qr }) =>
      qr.toDataURL(uri, { errorCorrectionLevel: "M", margin: 4, scale: 6 })
    ).then(result => { if (active) setImage(result) })
      .catch(() => { if (active) setImage("") })
    return () => { active = false }
  }, [uri, ios])
  return (
    <section className={styles.phoneLogin} aria-label="Connect with iPhone">
      <strong>Burrito Wallet for iPhone</strong>
      {prompt && !remaining ? <span role="status">Connection expired. Create a new code.</span>
        : !prompt || (!ios && image === undefined) ? <span role="status">Preparing secure login…</span>
        : !ios && !image ? <span role="alert">Could not display the QR code. Cancel and try again.</span>
        : <>
          {!ios && <img src={image} width="196" height="196" alt="Burrito Wallet login QR code" />}
          <span>{ios ? "Remember this code, then enter it in the app."
            : "Scan with Burrito Wallet and enter this code."}</span>
          <strong className={styles.phonePin} data-testid="phone-code">{prompt.pin}</strong>
          <span>{chain.name} · Read only. No transactions.</span>
          <span role="timer" className={styles.phoneTimer}>
            Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
          </span>
          {ios && <a href={prompt.uri} className="uiButton uiButtonPrimary">Open Burrito Wallet</a>}
          {ios && <span>Return to this tab after approving.</span>}
        </>}
      <button className={styles.actionButton} type="button" onClick={cancel}>Cancel connection</button>
    </section>
  )
}

const ConnectModal = ({ open, onClose }: ConnectModalProps) => {
  const { chain, chainKey } = useAppChain()
  const { connectors, connect, status, account, connectorId, error, disconnect, phonePrompt } =
    useWallet()
  const isConnecting = status === "connecting"
  const phonePending = isConnecting && connectorId === "burrito-phone"
  const close = useCallback(() => {
    if (phonePending) void disconnect()
    onClose()
  }, [onClose, phonePending, disconnect])
  const titleId = useId()
  const modalRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = close
  }, [close])

  useEffect(() => {
    if (!open) return
    const modal = modalRef.current
    if (!modal) return
    const previousFocus = document.activeElement
    modal.focus({ preventScroll: true })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        closeRef.current()
        return
      }
      if (event.key !== "Tab") return
      const controls = [...modal.querySelectorAll<HTMLElement>(
        "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]"
      )].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      const active = document.activeElement
      if (!first || !last) {
        event.preventDefault()
        modal.focus({ preventScroll: true })
      } else if (event.shiftKey && (active === first || active === modal || !modal.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || active === modal || !modal.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("keydown", handleKeyDown)
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [open])

  useEffect(() => {
    // A handoff can finish after the user has scrolled down the connector list.
    if (open && (isConnecting || error) && modalRef.current) {
      modalRef.current.scrollTop = 0
    }
  }, [open, isConnecting, error])

  useEffect(() => {
    if (!open) return
    if (!connectors.some((connector) => connector.id === "keplr-mobile" && connector.available)) {
      return
    }
    preloadWalletRuntime()
  }, [connectors, open])

  const walletLabel = account?.name?.trim()
    ? account.name.trim()
    : getWalletConnectorLabel(connectorId)
  const walletBadge = getWalletConnectorBadge(connectorId)
  const finderUrl = account
    ? getAddressExplorerUrl(chainKey, account.address)
    : ""

  if (!open) return null

  if (typeof document === "undefined") {
    return null
  }

  // Use the wallet capability, not the viewport: a phone browser can
  // legitimately expose an extension, and a tablet can run the native app.
  const inApp = connectors.some(({ id, available }) => id === "burrito-native" && available)
  const allowPhone = !inApp && !account && (
    (import.meta.env.DEV && location.hostname === "127.0.0.1") ||
    (import.meta.env.VITE_BURRITO_PHONE_LOGIN === "1" && location.origin === "https://app.burrito.money")
  )
  const choices = connectors
    .filter(({ id, available, type }) => {
      // An unavailable in-app bridge isn't a second way to connect an iPhone.
      if ((allowPhone || connectorId === "burrito-phone") && id === "burrito-native" && !available)
        return false
      return !inApp || type !== "extension" || available
    })
    .sort((a, b) => Number(b.available) - Number(a.available))

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={close}
    >
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <div>
            <div className={styles.title} id={titleId}>Connect wallet</div>
            <div className={styles.subtitle}>{chain.name}</div>
          </div>
          <button
            aria-label="Close"
            className={styles.closeButton}
            type="button"
            onClick={close}
          >
            <span />
            <span />
          </button>
        </div>

        {account ? (
          <>
            <div className={styles.connected} data-phone-login={connectorId === "burrito-phone" || undefined}>
              <div className={styles.connectedInfo}>
                <span className={styles.connectedIcon}>{walletBadge}</span>
                <div className={styles.connectedText}>
                  <div className={styles.connectedLabel}>Connected</div>
                  <div className={styles.connectedName} title={walletLabel}>
                    {walletLabel}
                  </div>
                  <div className={styles.connectedAddress}>
                    {shortenAddress(account.address)}
                  </div>
                </div>
              </div>
              <button
                className="uiButton uiButtonOutline"
                type="button"
                onClick={disconnect}
              >
                Disconnect
              </button>
            </div>
            <div className={styles.connectedActions}>
              <a
                className={styles.actionLink}
                href={finderUrl}
                target="_blank"
                rel="noreferrer"
              >
                View account address
              </a>
              <CopyAddressButton
                address={account.address}
                chainId={chain.chainId}
                className={styles.actionButton}
                label="Copy address"
                duration={2000}
              />
            </div>
          </>
        ) : null}

        {isConnecting && connectorId === "burrito-extension" ? (
          <div className={styles.connectionHint} role="status">
            Continue in Burrito Wallet. Finish or cancel the request there before
            switching networks. Closing this panel does not cancel the request.
          </div>
        ) : null}
        {isConnecting && connectorId === "keplr-mobile" ? (
          <div className={styles.connectionHint} role="status">
            Waiting for Keplr. Open Keplr to approve or decline the connection,
            then return to {inApp ? "Burrito Wallet" : "this browser tab"}. Closing this panel does not cancel the request.
            <button type="button" className={styles.actionButton} onClick={() => void disconnect()}>
              {inApp ? "Stop waiting in Burrito Wallet" : "Stop waiting in this browser"}
            </button>
          </div>
        ) : null}
        {error ? <div className={styles.error} role="alert">{error}</div> : null}

        {phonePending ? <PhoneLogin key={phonePrompt?.uri} prompt={phonePrompt} cancel={() => void disconnect()} /> :
        <div className={styles.list}>
          {allowPhone && <button type="button" className={styles.walletRow} disabled={isConnecting}
            onClick={() => void connect("burrito-phone")}>
            <div>
              <div className={styles.walletName}>Connect with iPhone</div>
              <div className={styles.walletMeta}>Burrito Wallet · Read only</div>
            </div>
          </button>}
          {choices.map((connector) => (
            <button
              key={connector.id}
              className={styles.walletRow}
              type="button"
              disabled={!connector.available || isConnecting}
              onFocus={
                connector.id === "keplr-mobile" ? preloadWalletRuntime : undefined
              }
              onPointerEnter={
                connector.id === "keplr-mobile" ? preloadWalletRuntime : undefined
              }
              onClick={() => connect(connector.id)}
            >
              <div>
                <div className={styles.walletName}>{connector.label}</div>
                <div className={styles.walletMeta}>
                  {connector.id === "keplr-mobile" ? "External app" :
                    connector.type === "mobile" ? "Mobile" : "Extension"}
                </div>
              </div>
              {!connector.available ? (
                <span className={styles.walletBadge}>Unavailable</span>
              ) : null}
            </button>
          ))}
        </div>}
      </div>
    </div>,
    document.body
  )
}

export default ConnectModal
