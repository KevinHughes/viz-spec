/** The packer inlines shader files as text. */
declare module '*.wgsl' {
  const source: string
  export default source
}
