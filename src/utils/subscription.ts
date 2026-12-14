// Memoize only a successful subscription. A later operation may retry a failed bind.
export function subscribeOnce(bind: () => Promise<unknown>) {
  let ready: Promise<void> | undefined
  return () =>
    (ready ??= bind().then(
      () => undefined,
      () => {
        ready = undefined
        throw 'EVENTS'
      },
    ))
}
