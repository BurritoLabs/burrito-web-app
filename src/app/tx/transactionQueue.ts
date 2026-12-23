// A second click is not permission to ask for another signature later.
// Both composite and split sign/broadcast paths share this synchronous guard.
const inFlight = new Set<string>()

export const runExclusiveTransaction = async <T>(
  key: string,
  operation: () => Promise<T>
): Promise<T> => {
  if (inFlight.has(key)) throw new Error("A transaction is already in progress for this account.")
  inFlight.add(key)
  try {
    return await operation()
  } finally {
    inFlight.delete(key)
  }
}
