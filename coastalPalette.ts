// Visual measurements from the local Street View sample in temp_streetviews.
// Values are deliberately muted so the golden-hour light can supply the warmth.
export const coastalPalette = {
  plaster: 0xd9d5c8,
  chalk: 0xe8e2d4,
  charcoal: 0x282732,
  roof: 0x515860,
  roofWarm: 0x66635b,
  timber: 0x785b45,
  stone: 0xa98f77,
  road: 0x666761,
  beach: 0xc4bba5,
  wetSand: 0x989fa0,
  fynbos: 0x677a4b,
  fynbosSilver: 0x9a9a78,
  fynbosPink: 0x9d7770,
  rock: 0x655d55,
  accentTeal: 0x4e9da0,
  accentBlue: 0x496a79,
  accentBurgundy: 0x873d50,
  accentYellow: 0xd6bb49,
  paintOptions: [0xd9d5c8, 0xe8e2d4, 0xe4dfd3, 0xcac5b6, 0xb8b4a7, 0xa9a39a],
  roofOptions: [0x515860, 0x5e6568, 0x686c6b, 0x76756e, 0x4a5056, 0x704944],
  timberOptions: [0x785b45, 0x665246, 0x58483f],
  shrubOptions: [0x677a4b, 0x7d8b5a, 0x8e946c, 0x9d7770, 0x657657],
  density: {
    background: 0.9,
    lot: 0.73,
    roadside: 0.68,
    verge: 0.74,
  },
} as const

export type CoastalPalette = typeof coastalPalette
