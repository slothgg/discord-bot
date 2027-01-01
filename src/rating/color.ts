/** WN8 구간별 색상. 하한 이상이면 그 색을 쓴다 */
const WN8_COLORS: readonly [min: number, color: number][] = [
  [2900, 0x401370], // super unicum
  [2450, 0x783eb6], // unicum
  [2000, 0x3a72c6], // great
  [1600, 0x4199bf], // very good
  [1200, 0x4d7326], // good
  [900, 0x849b24], // above average
  [650, 0xccb800], // average
  [450, 0xcc7a00], // below average
  [300, 0xcd3333], // bad
];

const VERY_BAD = 0x930d0e;
/** WN8을 모를 때 */
export const NEUTRAL_COLOR = 0x0099ff;

export function wn8Color(wn8: number | string | null | undefined): number {
  if (
    wn8 === null ||
    wn8 === undefined ||
    (typeof wn8 === 'string' && wn8.trim() === '')
  ) {
    return NEUTRAL_COLOR;
  }
  const value = Number(wn8);
  if (!Number.isFinite(value)) {
    return NEUTRAL_COLOR;
  }
  for (const [min, color] of WN8_COLORS) {
    if (value >= min) {
      return color;
    }
  }
  return VERY_BAD;
}
