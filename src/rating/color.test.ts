import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEUTRAL_COLOR, wn8Color } from './color.ts';

test('구간 경계값도 색이 정해진다', () => {
  assert.equal(wn8Color(299.99), 0x930d0e);
  assert.equal(wn8Color(300), 0xcd3333);
  assert.equal(wn8Color(449.5), 0xcd3333);
  assert.equal(wn8Color(450), 0xcc7a00);
  assert.equal(wn8Color(1199.99), 0x849b24);
  assert.equal(wn8Color(1200), 0x4d7326);
  assert.equal(wn8Color('2900'), 0x401370);
  assert.equal(wn8Color(5000), 0x401370);
  assert.equal(wn8Color(0), 0x930d0e);
});

test('값이 없거나 숫자가 아니면 기본색', () => {
  assert.equal(wn8Color(null), NEUTRAL_COLOR);
  assert.equal(wn8Color(undefined), NEUTRAL_COLOR);
  assert.equal(wn8Color(''), NEUTRAL_COLOR);
  assert.equal(wn8Color('abc'), NEUTRAL_COLOR);
});

test('공백만 있는 WN8은 기본색', () => {
  assert.equal(wn8Color(' '), NEUTRAL_COLOR);
  assert.equal(wn8Color('\t\n'), NEUTRAL_COLOR);
  assert.equal(wn8Color('\u00a0'), NEUTRAL_COLOR);
  assert.equal(wn8Color('\r\n \t'), NEUTRAL_COLOR);
});

test('공백으로 둘러싼 숫자는 기존 색상 유지', () => {
  assert.equal(wn8Color(' 0 '), 0x930d0e);
  assert.equal(wn8Color('\t2900\n'), 0x401370);
});
