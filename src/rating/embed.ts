import type { APIEmbed, APIEmbedField } from 'discord.js';
import type { Clan, RecentStats, Stats, User } from '../api/types.ts';
import { NEUTRAL_COLOR, wn8Color } from './color.ts';

export type RecentPeriod = 'recent1000' | 'recent24hr';

export const PERIOD_TITLE: Record<RecentPeriod, string> = {
  recent1000: '최근 1000판 레이팅',
  recent24hr: '최근 24시간 레이팅',
};

const BRAND = 'Sloth.gg';

function userLabel(user: User, clan: Clan | null): string {
  return clan ? `${user.username} [${clan.clanTag}]` : user.username;
}

function profileUrl(user: User): string {
  return `https://tomato.gg/stats/ASIA/${encodeURIComponent(user.username)}=${user.userWarId}`;
}

/** 변화량 표기: "+12.30", "-0.50", 없으면 "0" */
export function formatDiff(diff: string | number | null | undefined): string {
  if (diff === null || diff === undefined || diff === '') {
    return '0';
  }
  const value = Number(diff);
  if (!Number.isFinite(value) || value === 0) {
    return '0';
  }
  return value > 0 ? `+${diff}` : String(diff);
}

function show(value: string | number | null | undefined, suffix = ''): string {
  return value === null || value === undefined || value === ''
    ? '-'
    : `${value}${suffix}`;
}

function clanField(clan: Clan | null): APIEmbedField[] {
  if (!clan) {
    return [];
  }
  return [
    {
      name: `소속 클랜 ${clan.clanName} [${clan.clanTag}]`,
      // 필드 값은 비어 있으면 안 되고 1024자를 넘으면 안 된다
      value: (clan.description?.trim() || '-').slice(0, 1024),
    },
  ];
}

function base(
  user: User,
  clan: Clan | null,
  title: string,
): Omit<APIEmbed, 'color' | 'fields'> {
  return {
    title: `${userLabel(user, clan)} ${title}`,
    url: profileUrl(user),
    author: { name: BRAND },
    description: `≫ ${userLabel(user, clan)} ≪ 유저의 ${title}입니다.`,
    ...(clan?.emblemUrl ? { thumbnail: { url: clan.emblemUrl } } : {}),
    footer: { text: BRAND },
  };
}

/** /레이팅: 전체 전적과 직전 조회 대비 변화량 */
export function ratingEmbed(
  user: User,
  clan: Clan | null,
  stats: Stats,
  now = new Date(),
): APIEmbed {
  const rating = stats.rating;
  return {
    ...base(user, clan, '레이팅'),
    color: rating ? wn8Color(rating.wn8) : NEUTRAL_COLOR,
    fields: [
      {
        name: 'WN8',
        value: `${show(rating?.wn8)} (${formatDiff(stats.compareWN8)})`,
        inline: true,
      },
      {
        name: '판 수',
        value: `${show(rating?.battleCount)} (${formatDiff(stats.compareBattleCount)})`,
        inline: true,
      },
      {
        name: '승률',
        value: `${show(rating?.winRate, '%')} (${formatDiff(stats.compareWinRate)})`,
        inline: true,
      },
      ...clanField(clan),
    ],
    timestamp: now.toISOString(),
  };
}

/** /라천배, /24: 최근 전적. 그 기간에 판이 없으면 값이 null이다 */
export function recentEmbed(
  user: User,
  clan: Clan | null,
  period: RecentPeriod,
  recent: RecentStats | null | undefined,
  now = new Date(),
): APIEmbed {
  return {
    ...base(user, clan, PERIOD_TITLE[period]),
    color: wn8Color(recent?.wn8),
    fields: [
      { name: 'WN8', value: show(recent?.wn8), inline: true },
      { name: '판 수', value: show(recent?.battles ?? 0), inline: true },
      { name: '승률', value: show(recent?.winRate, '%'), inline: true },
      ...clanField(clan),
    ],
    timestamp: now.toISOString(),
  };
}
