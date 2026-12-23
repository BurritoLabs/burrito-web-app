import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"

const resolveBrowser = createRequire(import.meta.url).resolve

const getGitRelease = () => {
  try {
    return execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
      encoding: "utf8",
      windowsHide: true
    }).trim()
  } catch {
    return "local"
  }
}

const appRelease =
  process.env.VITE_APP_RELEASE?.trim() ||
  process.env.CF_PAGES_COMMIT_SHA?.slice(0, 12) ||
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
  getGitRelease()

const hasPackage = (id: string, pkg: string) =>
  id.includes(`/node_modules/${pkg}/`) || id.includes(`\\node_modules\\${pkg}\\`)

const hasPackageScope = (id: string, scope: string) =>
  id.includes(`/node_modules/${scope}/`) ||
  id.includes(`\\node_modules\\${scope}\\`)

// https://vite.dev/config/
export default defineConfig({
  define: {
    __BURRITO_RELEASE__: JSON.stringify(appRelease)
  },
  plugins: [react()],
  // The browser wallet only needs these Node compatibility imports.
  // Do not ship a second crypto implementation or a VM to the browser.
  resolve: {
    alias: {
      buffer: resolveBrowser("buffer/"),
      events: resolveBrowser("events/"),
      stream: resolveBrowser("stream-browserify"),
      string_decoder: resolveBrowser("string_decoder/"),
      util: resolveBrowser("util/")
    }
  },
  build: {
    manifest: true,
    minify: "terser",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined

          if (hasPackage(id, "lightweight-charts")) return "chart"
          if (hasPackage(id, "@tanstack/react-query")) return "query"
          if (hasPackage(id, "cosmjs-types")) return "cosmos-proto"
          if (hasPackage(id, "@keplr-wallet/proto-types")) return "keplr-proto"
          if (hasPackage(id, "@terra-money")) return "terra-tools"
          if (hasPackage(id, "protobufjs") || hasPackage(id, "long")) {
            return "protobuf"
          }
          if (
            hasPackage(id, "bn.js") ||
            hasPackage(id, "elliptic") ||
            hasPackage(id, "hash.js") ||
            hasPackage(id, "hmac-drbg") ||
            hasPackage(id, "inherits") ||
            hasPackage(id, "minimalistic-assert") ||
            hasPackage(id, "minimalistic-crypto-utils") ||
            hasPackage(id, "safe-buffer")
          ) {
            return "crypto-vendor"
          }
          if (hasPackageScope(id, "@noble")) return "noble-crypto"
          if (
            hasPackage(id, "react-router") ||
            hasPackage(id, "react-router-dom") ||
            hasPackage(id, "react-dom") ||
            hasPackage(id, "react") ||
            hasPackage(id, "scheduler")
          ) {
            return "react-vendor"
          }
          if (hasPackage(id, "qrcode")) return "qrcode"

          return undefined
        }
      }
    }
  },
  server: {
    proxy: {
      "/coingecko": {
        target: "https://api.coingecko.com/api/v3",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/coingecko/, "")
      },
      "/keybase": {
        target: "https://keybase.burrito.money",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/keybase/, "")
      },
      "/burrito-api": {
        target: "https://api.burrito.money",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/burrito-api/, "")
      }
    }
  }
})
