import { vi } from 'vitest'

/** For tests: Workers KV as far as the Worker uses it, a map with its calls recorded. */
export function fakeCounters(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  const get = vi.fn((key: string) => Promise.resolve(store.get(key) ?? null))
  const put = vi.fn<(key: string, value: string, options?: KVNamespacePutOptions) => Promise<void>>(
    (key, value) => {
      store.set(key, value)
      return Promise.resolve()
    },
  )
  return { store, get, put, kv: { get, put } as unknown as KVNamespace }
}
