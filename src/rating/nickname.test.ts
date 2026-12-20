import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidNickname } from './nickname.ts';

test('영문·숫자·밑줄 3~24자만 받는다', () => {
  for (const ok of ['abc', 'Player_01', 'a'.repeat(24), ' spaced_ok ']) {
    assert.equal(isValidNickname(ok), true, ok);
  }
  for (const bad of [
    'ab',
    'a'.repeat(25),
    '한글닉',
    'bad name',
    'a/b',
    '../x',
    '',
  ]) {
    assert.equal(isValidNickname(bad), false, bad);
  }
});
