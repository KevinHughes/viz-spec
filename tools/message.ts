/** One line, without what Playwright adds around an error from the browser. */
export function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message
    .replace(/^\w+\.evaluate: (Error: )?/, '')
    .replace(/\n {4}at .*/gs, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
}
