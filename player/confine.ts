// Takes away what visualizers could use to leave their worker.

/**
 * Removes the means to start another worker. One that runs a script of the player would get the content security
 * policy of that script, not of this worker. The server sends the policy with every script too, so this is a second lock.
 */
export function removeWorkers(scope: object): void {
  for (let holder: object | null = scope; holder; holder = Object.getPrototypeOf(holder)) {
    for (const name of ['Worker', 'SharedWorker']) {
      if (!Reflect.deleteProperty(holder, name)) throw new Error(`${name} can't be removed`)
    }
  }
}
