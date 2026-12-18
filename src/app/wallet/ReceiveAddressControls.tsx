import { useEffect, useRef, useState } from "react"

type Destination = { address: string; chainId: string }
type QrProps = Destination & { statusClassName: string }
type CopyProps = Destination & { label: string; className: string; duration: number }

// A new destination must discard the previous result in the render itself,
// before an effect runs. This also isolates A → B → A and closing/reopening.
export const ReceiveAddressQr = (props: QrProps) => (
  <AddressQr key={`${props.chainId}:${props.address}`} {...props} />
)

const AddressQr = ({ address, statusClassName }: QrProps) => {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    if (!address) return
    let active = true
    const build = async () => {
      try {
        const { default: QRCode } = await import("qrcode")
        if (!active) return
        const dataUrl = await QRCode.toDataURL(address, {
          // Keep every module square and the quiet zone opaque in either theme.
          scale: 12,
          margin: 4,
          color: { dark: "#10211A", light: "#FFFFFF" }
        })
        if (active) setUrl(dataUrl)
      } catch {
        if (active) setUrl(null)
      }
    }
    void build()
    return () => { active = false }
  }, [address])

  if (!address) return <div className={statusClassName}>Connect wallet to show QR</div>
  if (url) return <img src={url} alt="Wallet address QR code" />
  return <div className={statusClassName}>{url === null ? "QR code unavailable" : "Loading QR code..."}</div>
}

export const CopyAddressButton = (props: CopyProps) => (
  <AddressButton key={`${props.chainId}:${props.address}`} {...props} />
)

const AddressButton = ({ address, label, className, duration }: CopyProps) => {
  const [copied, setCopied] = useState(false)
  const attempt = useRef(0)
  const timer = useRef<number>(undefined)

  useEffect(() => () => {
    attempt.current++
    window.clearTimeout(timer.current)
  }, [])

  const copy = async () => {
    const id = ++attempt.current
    window.clearTimeout(timer.current)
    setCopied(false)
    try {
      await navigator.clipboard.writeText(address)
    } catch {
      return
    }
    if (attempt.current !== id) return
    setCopied(true)
    timer.current = window.setTimeout(() => setCopied(false), duration)
  }

  return (
    <button className={className} type="button" onClick={copy} disabled={!address}>
      {copied ? "Copied" : label}
    </button>
  )
}
