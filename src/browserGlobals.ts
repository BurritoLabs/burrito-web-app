import { Buffer } from "buffer"
import process from "process"

// Legacy wallet SDKs also reference these names without importing them.
// Keep any globals already supplied by the browser or native host.
const host = globalThis as typeof globalThis & {
  Buffer?: typeof Buffer
  global?: typeof globalThis
  process?: typeof process
}
host.Buffer ??= Buffer
host.global ??= globalThis
host.process ??= process
