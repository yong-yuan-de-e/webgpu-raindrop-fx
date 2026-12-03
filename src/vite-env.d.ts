declare module '*.wgsl?raw' {
  const code: string
  export default code
}

declare module '*.png?inline' {
  const url: string
  export default url
}
