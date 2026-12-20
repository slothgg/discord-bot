/** World of Tanks 닉네임: 영문·숫자·밑줄 3~24자 */
const NICKNAME = /^[A-Za-z0-9_]{3,24}$/;

export const NICKNAME_MIN = 3;
export const NICKNAME_MAX = 24;

export function isValidNickname(input: string): boolean {
  return NICKNAME.test(input.trim());
}
