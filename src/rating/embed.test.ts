import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Clan, User } from '../api/types.ts';
import { formatDiff, ratingEmbed, recentEmbed } from './embed.ts';

const user: User = {
  id: 1,
  username: 'Player_01',
  userWarId: 2001,
  clanWarId: 500,
};
const clan: Clan = {
  clanId: 500,
  clanTag: 'SLTH',
  clanName: 'Sloth',
  description: '',
  emblemUrl: 'https://example.com/e.png',
};
const now = new Date('2026-12-20T00:00:00Z');

test('레이팅: 클랜이 있으면 태그·엠블럼·클랜 필드를 넣는다', () => {
  const embed = ratingEmbed(
    user,
    clan,
    {
      rating: { wn8: '1834.52', winRate: '53.1', battleCount: 12000 },
      compareWN8: '12.30',
      compareWinRate: '-0.05',
      compareBattleCount: '0.00',
    },
    now,
  );
  assert.equal(embed.title, 'Player_01 [SLTH] 레이팅');
  assert.equal(embed.color, 0x4199bf);
  assert.deepEqual(embed.thumbnail, { url: 'https://example.com/e.png' });
  assert.deepEqual(
    embed.fields?.map((f) => f.value),
    ['1834.52 (+12.30)', '12000 (0)', '53.1% (-0.05)', '-'],
  );
  assert.equal(embed.fields?.[3]?.name, '소속 클랜 Sloth [SLTH]');
  assert.equal(embed.url, 'https://tomato.gg/stats/ASIA/Player_01=2001');
  assert.equal(embed.timestamp, '2026-12-20T00:00:00.000Z');
});

test('레이팅: 클랜도 전적도 없으면 빈 값으로 보여준다', () => {
  const embed = ratingEmbed({ ...user, clanWarId: null }, null, {}, now);
  assert.equal(embed.title, 'Player_01 레이팅');
  assert.equal(embed.thumbnail, undefined);
  assert.equal(embed.color, 0x0099ff);
  assert.deepEqual(
    embed.fields?.map((f) => f.value),
    ['- (0)', '- (0)', '- (0)'],
  );
});

test('최근 전적: 그 기간에 판이 없으면(null) 깨지지 않는다', () => {
  const embed = recentEmbed(
    user,
    null,
    'recent24hr',
    { battles: 0, wn8: null, winRate: null },
    now,
  );
  assert.equal(embed.title, 'Player_01 최근 24시간 레이팅');
  assert.deepEqual(
    embed.fields?.map((f) => f.value),
    ['-', '0', '-'],
  );
  assert.equal(
    recentEmbed(user, null, 'recent1000', undefined, now).fields?.[1]?.value,
    '0',
  );
});

test('최근 1000판', () => {
  const embed = recentEmbed(
    user,
    clan,
    'recent1000',
    { battles: 1000, wn8: 2100, winRate: 55.5 },
    now,
  );
  assert.equal(embed.title, 'Player_01 [SLTH] 최근 1000판 레이팅');
  assert.equal(embed.color, 0x3a72c6);
  assert.deepEqual(
    embed.fields?.slice(0, 3).map((f) => f.value),
    ['2100', '1000', '55.5%'],
  );
});

test('formatDiff', () => {
  assert.equal(formatDiff('3.10'), '+3.10');
  assert.equal(formatDiff('-1.00'), '-1.00');
  assert.equal(formatDiff('0.00'), '0');
  assert.equal(formatDiff(undefined), '0');
});

test('WN8이 공백뿐이면 레이팅에 기본색을 표시한다', () => {
  const embed = ratingEmbed(
    user,
    null,
    { rating: { wn8: ' ', winRate: '53.1', battleCount: 12000 } },
    now,
  );
  assert.equal(embed.color, 0x0099ff);
});
