// Asks the browser for the graphics card.

const TRIES = 5
const PAUSE = 400

/**
 * Asks again before it gives up. Chrome can say that there is no graphics card while its graphics process starts, and find
 * it a moment later.
 */
export async function findAdapter(gpu: GPU, wait: (then: () => void, ms: number) => unknown = setTimeout): Promise<GPUAdapter | null> {
  for (let left = TRIES; ; left--) {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
    if (adapter || left <= 1) return adapter
    await new Promise<void>((resolve) => void wait(resolve, PAUSE))
  }
}
