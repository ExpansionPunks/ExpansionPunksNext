/** A CryptoPunk image, served as a static 24x24 PNG (only those that are some punk's sibling). */
export function cryptoPunkSrc(id: number) {
  return `/collection/cryptopunks/punk${String(id).padStart(4, "0")}.png`;
}

export function cryptoPunkUrl(id: number) {
  return `https://cryptopunks.app/cryptopunks/details/${id}`;
}
