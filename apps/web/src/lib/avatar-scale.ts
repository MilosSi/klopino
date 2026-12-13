/** The longest side an avatar needs — rendered at ~34px, 1024 is generous. */
const MAX_SIDE = 1024;
/** The server minimum for the SHORT side (mirrors AVATAR_CONSTRAINTS). */
const MIN_SIDE = 200;

/**
 * Target size for client-side avatar downscaling: fit the long side to 1024
 * keeping aspect, but never push the short side below the 200px server
 * minimum (extreme panoramas scale less instead). Images already inside the
 * box — including sub-minimum ones the server will name precisely — pass
 * through unchanged.
 */
export function fitAvatarSize(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (long <= MAX_SIDE) return { width, height };

  let scale = MAX_SIDE / long;
  if (short * scale < MIN_SIDE && short >= MIN_SIDE) {
    scale = MIN_SIDE / short;
  }
  if (scale >= 1) return { width, height };
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
