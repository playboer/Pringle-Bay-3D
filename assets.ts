// The single-file build embeds this small asset set. Vite serves the originals in development.
export function asset(file: string) {
  const embedded = (window as Window & { pringleAssets?: Record<string, string> }).pringleAssets
  return embedded?.[file] ?? './' + file
}
