import type { APIEmbed } from 'discord.js';
import { wn8Color } from '../rating/color.ts';

/** wn8.rating.changed 메시지 (infra/pipeline/docs/topics.md) */
export interface RatingChanged {
  accountId: number;
  nickname: string | null;
  clanId: number;
  runDate: string;
  previousWn8: number | null;
  wn8: number;
}

/** 직전 WN8보다 이 비율 이상 바뀌면 알린다 (0단계 결정, 2026-12-23) */
export const ALERT_THRESHOLD = 0.03;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Kafka 메시지 값을 읽는다. 형식이 다르면 null */
export function parseRatingChanged(value: string): RatingChanged | null {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (
    !isNumber(m.accountId) ||
    !isNumber(m.wn8) ||
    !(m.previousWn8 === null || isNumber(m.previousWn8)) ||
    typeof m.runDate !== 'string' ||
    !DATE.test(m.runDate)
  ) {
    return null;
  }
  return {
    accountId: m.accountId as number,
    nickname: typeof m.nickname === 'string' ? m.nickname : null,
    clanId: isNumber(m.clanId) ? (m.clanId as number) : 0,
    runDate: m.runDate,
    previousWn8: m.previousWn8 as number | null,
    wn8: m.wn8 as number,
  };
}

/** |wn8 - 직전| / 직전 ≥ 3%. 직전 값이 없거나 0 이하면 알리지 않는다 */
export function shouldAlert(change: RatingChanged): boolean {
  const previous = change.previousWn8;
  if (previous === null || previous <= 0) return false;
  return Math.abs(change.wn8 - previous) / previous >= ALERT_THRESHOLD;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function signed(value: number, suffix = ''): string {
  const text = `${round2(Math.abs(value)).toFixed(2)}${suffix}`;
  return value > 0 ? `+${text}` : value < 0 ? `-${text}` : text;
}

/** 채널로 보낼 알림. 닉네임은 등록할 때 저장한 것을 쓴다(메시지에는 보통 없다) */
export function ratingChangedEmbed(
  nickname: string,
  change: RatingChanged,
): APIEmbed {
  const previous = change.previousWn8 ?? 0;
  const diff = change.wn8 - previous;
  const percent = previous > 0 ? (diff / previous) * 100 : 0;
  const direction = diff >= 0 ? '올랐습니다' : '내려갔습니다';
  return {
    title: `${nickname} WN8 ${diff >= 0 ? '상승' : '하락'}`,
    url: `https://tomato.gg/stats/ASIA/${encodeURIComponent(nickname)}=${change.accountId}`,
    author: { name: 'Sloth.gg' },
    description: `${nickname}의 WN8이 직전 계산보다 ${signed(percent, '%')} ${direction}.`,
    color: wn8Color(change.wn8),
    fields: [
      { name: '직전', value: round2(previous).toFixed(2), inline: true },
      { name: '지금', value: round2(change.wn8).toFixed(2), inline: true },
      { name: '변화', value: signed(diff), inline: true },
    ],
    footer: { text: `Sloth.gg · ${change.runDate} 수집 기준` },
  };
}
