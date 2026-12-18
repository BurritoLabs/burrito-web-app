import { defineConfig } from "@playwright/test"
import base from "./playwright.config"

// Opt-in iOS layout checks. Keep regular Chromium CI independent of WebKit.
export default defineConfig({
  ...base,
  projects: [
    {
      name: "tablet-webkit",
      use: { browserName: "webkit", hasTouch: true, isMobile: true, viewport: { width: 744, height: 1081 } }
    }
  ]
})
