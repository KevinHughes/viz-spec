/** The server answers 204 when there is no such file, as a 404 would show up as an error of its own. */
export async function fetchFile(folder: string, path: string): Promise<Uint8Array | undefined> {
  const response = await fetch(folder + path.split('/').map(encodeURIComponent).join('/'))
  if (!response.ok) throw new Error(await response.text())
  return response.status === 204 ? undefined : new Uint8Array(await response.arrayBuffer())
}
