/** Where a character stands decides how it sounds: x 0-100 is left to right, y 0-100 back to front. */
export function placeSound(x: number, y: number): { pan: number; volume: number; room: number } {
  return { pan: x / 50 - 1, volume: (60 + 0.4 * y) / 100, room: (50 - 0.4 * y) / 100 };
}
