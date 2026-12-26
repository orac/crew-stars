// The browser's storage can be blocked, so neither of these ever throws: we
// just don't remember.

type Store = 'localStorage' | 'sessionStorage'

export const read = (store: Store, key: string): string | null => {
  try {
    return window[store].getItem(key)
  } catch {
    return null
  }
}

export const write = (store: Store, key: string, value: string) => {
  try {
    window[store].setItem(key, value)
  } catch {
    // As above.
  }
}
