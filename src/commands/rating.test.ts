import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags, type APIEmbed } from 'discord.js';
import { ApiClient } from '../api/client.ts';
import {
  MESSAGE,
  commandDefinitions,
  handleRatingCommand,
  type RatingInteraction,
} from './rating.ts';

type Route = (url: URL) => { status: number; body?: unknown } | Promise<never>;

function fakeApi(route: Route) {
  const calls: string[] = [];
  const api = new ApiClient({
    baseUrl: 'http://api.test/',
    timeoutMs: 1000,
    fetch: (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      const res = await route(url);
      return new Response(
        res.body === undefined ? '' : JSON.stringify(res.body),
        {
          status: res.status,
        },
      );
    }) as typeof fetch,
  });
  return { api, calls };
}

function fakeInteraction(commandName: string, nickname: string) {
  const events: {
    type: string;
    content?: string;
    embeds?: APIEmbed[];
    flags?: number;
  }[] = [];
  const interaction: RatingInteraction = {
    commandName,
    options: { getString: () => nickname },
    reply: async (o) => void events.push({ type: 'reply', ...o }),
    deferReply: async () => void events.push({ type: 'defer' }),
    editReply: async (o) => void events.push({ type: 'edit', ...o }),
  };
  return { interaction, events };
}

const errors: string[] = [];
const logger = { error: (m: string) => void errors.push(m) };

const user = { id: 1, username: 'Player_01', userWarId: 2001, clanWarId: 500 };

test('잘못된 닉네임은 API를 부르지 않고 본인에게만 바로 답한다', async () => {
  const { api, calls } = fakeApi(() => ({ status: 500 }));
  const { interaction, events } = fakeInteraction('rating', '한글닉');
  await handleRatingCommand(interaction, api, logger);
  assert.deepEqual(events, [
    {
      type: 'reply',
      content: MESSAGE.INVALID_NICKNAME,
      flags: MessageFlags.Ephemeral,
    },
  ]);
  assert.deepEqual(calls, []);
});

test('/rating: 유저 → 클랜 → 전적 순으로 부르고 임베드로 답한다', async () => {
  const { api, calls } = fakeApi((url) => {
    if (url.pathname === '/users/Player_01') return { status: 200, body: user };
    if (url.pathname === '/clans/500')
      return {
        status: 200,
        body: {
          clanId: 500,
          clanTag: 'SLTH',
          clanName: 'Sloth',
          description: 'hi',
          emblemUrl: null,
        },
      };
    if (url.pathname === '/stats')
      return {
        status: 200,
        body: { rating: { wn8: '1500', winRate: '50', battleCount: 10 } },
      };
    return { status: 404 };
  });
  const { interaction, events } = fakeInteraction('rating', 'Player_01');
  await handleRatingCommand(interaction, api, logger);
  assert.deepEqual(calls, [
    '/users/Player_01',
    '/clans/500',
    '/stats?userWargamingId=2001',
  ]);
  assert.equal(events[0]?.type, 'defer');
  assert.equal(events[1]?.type, 'edit');
  assert.equal(events[1]?.embeds?.[0]?.title, 'Player_01 [SLTH] 레이팅');
});

test('클랜이 없으면 클랜을 조회하지 않고, 클랜 조회가 실패해도 전적은 보여준다', async () => {
  const noClan = fakeApi((url) =>
    url.pathname === '/users/Solo'
      ? { status: 200, body: { ...user, username: 'Solo', clanWarId: null } }
      : {
          status: 200,
          body: {
            rating: { recent24hr: { battles: 3, wn8: 900, winRate: 66.7 } },
          },
        },
  );
  const a = fakeInteraction('recent24h', 'Solo');
  await handleRatingCommand(a.interaction, noClan.api, logger);
  assert.deepEqual(noClan.calls, [
    '/users/Solo',
    '/stats/recent?userWargamingId=2001',
  ]);
  assert.equal(a.events[1]?.embeds?.[0]?.title, 'Solo 최근 24시간 레이팅');

  const clanDown = fakeApi((url) => {
    if (url.pathname === '/users/Player_01') return { status: 200, body: user };
    if (url.pathname === '/clans/500') return { status: 500 };
    return {
      status: 200,
      body: {
        rating: {
          recent1000battles: { battles: 1000, wn8: 1000, winRate: 50 },
        },
      },
    };
  });
  const b = fakeInteraction('recent1000', 'Player_01');
  await handleRatingCommand(b.interaction, clanDown.api, logger);
  assert.equal(b.events[1]?.embeds?.[0]?.title, 'Player_01 최근 1000판 레이팅');
});

test('없는 유저(404)면 없는 닉네임이라고 답하고 더 부르지 않는다', async () => {
  const { api, calls } = fakeApi(() => ({
    status: 404,
    body: { status: 404 },
  }));
  const { interaction, events } = fakeInteraction('rating', 'Nobody');
  await handleRatingCommand(interaction, api, logger);
  assert.deepEqual(calls, ['/users/Nobody']);
  assert.deepEqual(events.at(-1), {
    type: 'edit',
    content: MESSAGE.NICKNAME_NOT_FOUND,
  });
});

test('서버 오류나 응답 없음이면 실패 메시지로 답한다', async () => {
  const err500 = fakeApi(() => ({ status: 500 }));
  const a = fakeInteraction('rating', 'Player_01');
  await handleRatingCommand(a.interaction, err500.api, logger);
  assert.deepEqual(a.events.at(-1), {
    type: 'edit',
    content: MESSAGE.LOOKUP_FAILED,
  });

  const hung = fakeApi(() =>
    Promise.reject(new DOMException('timed out', 'TimeoutError')),
  );
  const b = fakeInteraction('rating', 'Player_01');
  await handleRatingCommand(b.interaction, hung.api, logger);
  assert.deepEqual(b.events.at(-1), {
    type: 'edit',
    content: MESSAGE.LOOKUP_FAILED,
  });
});

test('커맨드 정의: 한국어 이름과 닉네임 길이 제한', () => {
  const defs = commandDefinitions();
  assert.deepEqual(
    defs.map((d) => d.name),
    ['rating', 'recent1000', 'recent24h'],
  );
  assert.deepEqual(
    defs.map((d) => d.name_localizations?.ko),
    ['레이팅', '라천배', '24시간'],
  );
  const option = defs[0]?.options?.[0] as {
    min_length?: number;
    max_length?: number;
    required?: boolean;
  };
  assert.equal(option.required, true);
  assert.equal(option.min_length, 3);
  assert.equal(option.max_length, 24);
});

test('전적 조회가 404면 없는 닉네임이 아니라 조회 실패로 답한다', async () => {
  const { api } = fakeApi((url) => {
    if (url.pathname === '/users/Player_01') return { status: 200, body: user };
    return { status: 404, body: { status: 404 } };
  });
  const { interaction, events } = fakeInteraction('rating', 'Player_01');
  await handleRatingCommand(interaction, api, logger);
  assert.deepEqual(events.at(-1), {
    type: 'edit',
    content: MESSAGE.LOOKUP_FAILED,
  });
});
