// Linear data texture, including its preview. G increases upward in the image.
export function distortionRamp() {
  const size = 129
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      pixels[i] = Math.round(255 * x / (size - 1))
      pixels[i + 1] = Math.round(255 * (1 - y / (size - 1)))
      pixels[i + 3] = 255
    }
  }
  return { size, pixels }
}
