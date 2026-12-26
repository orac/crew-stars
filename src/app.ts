// Everything to do with being installed as an app.

/** Chrome's way of letting a page offer to install itself. */
type InstallEvent = Event & {prompt: () => Promise<unknown>}

/** Whether there's a newer build than this one, or null if there's no telling. */
export const isOutdated = async (): Promise<boolean | null> => {
  if (!import.meta.env.PROD) return null
  const script = document.querySelector<HTMLScriptElement>('script[type=module]')!.getAttribute('src')!
  try {
    const response = await fetch('./', {cache: 'no-cache'})
    return response.ok ? !(await response.text()).includes(script) : null
  } catch {
    return null
  }
}

/** `isIdle` is whether it's safe to reload. */
export const setUpApp = (isIdle: () => boolean) => {
  const button = document.getElementById('install') as HTMLButtonElement
  let offer: InstallEvent | null = null
  addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    offer = event as InstallEvent
    button.hidden = false
  })
  addEventListener('appinstalled', () => (button.hidden = true))
  button.addEventListener('click', () => {
    // Each offer can only be taken up once. If they decline, Chrome makes another.
    button.hidden = true
    void offer?.prompt()
    offer = null
  })

  // iPhones can only do it from the share menu.
  const {standalone, maxTouchPoints} = navigator as Navigator & {standalone?: boolean}
  document.getElementById('install-ios')!.hidden = standalone !== false || maxTouchPoints < 2

  if (import.meta.env.PROD) {
    // Without one, it just doesn't work offline.
    navigator.serviceWorker?.register('./sw.js').catch(console.warn)
  }

  /**
   * An app can stay open for days, but phones with different versions can't
   * play together. So this reloads if there's a newer one.
   */
  const refresh = async () => {
    if (!isIdle() || !(await isOutdated())) return
    const typing = document.activeElement instanceof HTMLInputElement
    if (isIdle() && !typing) location.reload()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh()
  })
  return {refresh}
}
