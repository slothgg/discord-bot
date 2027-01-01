import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DiscordAPIError, RESTJSONErrorCodes, type APIEmbed } from 'discord.js';
import { ApiClient } from '../api/client.ts';
import { handleValue } from './consumer.ts';
import { processRatingChanged } from './processor.ts';
import {
  parseRatingChanged,
  ratingChangedEmbed,
  shouldAlert,
  type RatingChanged,
} from './rating-changed.ts';
import {
  classifyDiscordError,
  type AlertSender,
  type SendResult,
} from './sender.ts';

const change: RatingChanged = {
  accountId: 2012345678,
  nickname: null,
  clanId: 500,
  runDate: '2026-12-22',
  previousWn8: 1800,
  wn8: 1854,
};

test('parseRatingChanged: topics.md 형식을 읽는다', () => {
  assert.deepEqual(
    parseRatingChanged(
      '{"accountId":2012345678,"nickname":null,"clanId":500,"runDate":"2026-12-22","previousWn8":1800,"wn8":1854}',
    ),
    change,
  );
  assert.equal(parseRatingChanged('not json'), null);
  assert.equal(
    parseRatingChanged(
      '{"accountId":"1","wn8":1,"runDate":"2026-12-22","previousWn8":1}',
    ),
    null,
  );
  assert.equal(
    parseRatingChanged(
      '{"accountId":1,"wn8":1,"runDate":"20261222","previousWn8":1}',
    ),
    null,
  );
});

test('shouldAlert: 직전 대비 3% 이상만', () => {
  assert.equal(shouldAlert({ ...change, wn8: 1854 }), true); // +3.0%
  assert.equal(shouldAlert({ ...change, wn8: 1853.9 }), false);
  assert.equal(shouldAlert({ ...change, wn8: 1746 }), true); // -3.0%
  assert.equal(shouldAlert({ ...change, wn8: 1746.1 }), false);
  assert.equal(shouldAlert({ ...change, previousWn8: null }), false);
  assert.equal(shouldAlert({ ...change, previousWn8: 0, wn8: 100 }), false);
});

test('ratingChangedEmbed: 저장된 닉네임과 변화량', () => {
  const embed = ratingChangedEmbed('Sloth', change);
  assert.equal(embed.title, 'Sloth WN8 상승');
  assert.equal(
    embed.description,
    'Sloth의 WN8이 직전 계산보다 +3.00% 올랐습니다.',
  );
  assert.deepEqual(
    embed.fields?.map((f) => f.value),
    ['1800.00', '1854.00', '+54.00'],
  );
  assert.match(embed.footer!.text, /2026-12-22/);
  const down = ratingChangedEmbed('Sloth', { ...change, wn8: 1700 });
  assert.equal(down.title, 'Sloth WN8 하락');
  assert.match(down.description!, /-5\.56% 내려갔습니다/);
});

function discordError(code: number, status = 403) {
  return new DiscordAPIError(
    { code, message: 'x' },
    code,
    status,
    'POST',
    '/channels/1/messages',
    { body: undefined, files: undefined },
  );
}

test('classifyDiscordError', () => {
  assert.equal(
    classifyDiscordError(discordError(RESTJSONErrorCodes.UnknownChannel)),
    'gone',
  );
  assert.equal(
    classifyDiscordError(discordError(RESTJSONErrorCodes.MissingAccess)),
    'forbidden',
  );
  assert.equal(
    classifyDiscordError(discordError(RESTJSONErrorCodes.MissingPermissions)),
    'forbidden',
  );
  // 그 밖의 4xx는 다시 보내도 같으므로 건너뛴다
  assert.equal(
    classifyDiscordError(
      discordError(RESTJSONErrorCodes.InvalidFormBodyOrContentType, 400),
    ),
    'rejected',
  );
  // 429와 5xx는 다시 해 본다
  assert.equal(classifyDiscordError(discordError(0, 429)), null);
  assert.equal(classifyDiscordError(discordError(0, 500)), null);
  assert.equal(classifyDiscordError(new Error('ECONNRESET')), null);
});

/** server를 흉내 낸다. 보낸 기록을 실제로 쌓아 중복 방지를 확인한다 */
function fakeServer(subscriptions: { channelId: string; nickname: string }[]) {
  const delivered = new Set<string>();
  const removed: string[] = [];
  let failNext = 0;
  let failPosts = 0;
  const api = new ApiClient({
    baseUrl: 'http://api.test',
    botApiKey: 'k',
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      if (failNext > 0) {
        failNext--;
        return new Response('', { status: 503 });
      }
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const json = (body: unknown, status = 200) =>
        new Response(body === undefined ? null : JSON.stringify(body), {
          status,
        });
      if (url.pathname === '/alerts/subscriptions' && method === 'GET') {
        return json(
          subscriptions
            .filter((s) => !removed.includes(s.channelId))
            .map((s) => ({
              ...s,
              accountId: change.accountId,
              guildId: '1',
              createdAt: '',
            })),
        );
      }
      if (url.pathname === '/alerts/subscriptions' && method === 'DELETE') {
        removed.push(url.searchParams.get('channelId')!);
        return json({ deleted: true });
      }
      if (url.pathname === '/alerts/deliveries' && method === 'GET') {
        const key = `${url.searchParams.get('accountId')}|${url.searchParams.get('runDate')}`;
        return json({
          channelIds: [...delivered]
            .filter((d) => d.endsWith(`|${key}`))
            .map((d) => d.split('|')[0]),
        });
      }
      if (url.pathname === '/alerts/deliveries' && method === 'POST') {
        if (failPosts > 0) {
          failPosts--;
          return new Response('', { status: 503 });
        }
        const b = JSON.parse(String(init?.body));
        delivered.add(`${b.channelId}|${b.accountId}|${b.runDate}`);
        return json(undefined, 204);
      }
      return json(undefined, 404);
    }) as typeof fetch,
  });
  return {
    api,
    delivered,
    removed,
    failNext: (n: number) => {
      failNext = n;
    },
    failPosts: (n: number) => {
      failPosts = n;
    },
  };
}

function fakeSender(results: Record<string, SendResult | 'throw'> = {}) {
  const sent: { channelId: string; embed: APIEmbed }[] = [];
  const sender: AlertSender = {
    send: async (channelId, embed) => {
      const r = results[channelId] ?? 'sent';
      if (r === 'throw') throw new Error('discord down');
      if (r === 'sent') sent.push({ channelId, embed });
      return r;
    },
  };
  return { sender, sent, results };
}

const quiet = { info: () => {}, error: () => {} };

test('processRatingChanged: 채널마다 보내고, 다시 처리하면 건너뛴다', async () => {
  const server = fakeServer([
    { channelId: '10', nickname: 'Sloth' },
    { channelId: '20', nickname: 'Sloth' },
  ]);
  const { sender, sent } = fakeSender();

  const first = await processRatingChanged(change, server.api, sender, quiet);
  assert.deepEqual([first.sent, first.skipped], [2, 0]);
  assert.equal(sent[0].embed.title, 'Sloth WN8 상승');

  const again = await processRatingChanged(change, server.api, sender, quiet);
  assert.deepEqual([again.sent, again.skipped], [0, 2]);
  assert.equal(sent.length, 2);
});

test('processRatingChanged: 중간에 실패하면 다시 처리할 때 못 보낸 채널만 보낸다', async () => {
  const server = fakeServer([
    { channelId: '10', nickname: 'Sloth' },
    { channelId: '20', nickname: 'Sloth' },
  ]);
  const fake = fakeSender({ '20': 'throw' });

  await assert.rejects(
    processRatingChanged(change, server.api, fake.sender, quiet),
  );
  assert.deepEqual(
    fake.sent.map((s) => s.channelId),
    ['10'],
  );

  fake.results['20'] = 'sent';
  const retry = await processRatingChanged(
    change,
    server.api,
    fake.sender,
    quiet,
  );
  assert.deepEqual([retry.sent, retry.skipped], [1, 1]);
  assert.deepEqual(
    fake.sent.map((s) => s.channelId),
    ['10', '20'],
  );
});

test('processRatingChanged: 없어진 채널은 등록을 지우고, 권한 없는 채널은 건너뛴다', async () => {
  const server = fakeServer([
    { channelId: '10', nickname: 'A' },
    { channelId: '20', nickname: 'B' },
    { channelId: '30', nickname: 'C' },
  ]);
  const { sender } = fakeSender({ '10': 'gone', '20': 'forbidden' });

  const result = await processRatingChanged(change, server.api, sender, quiet);
  assert.deepEqual([result.sent, result.removed, result.forbidden], [1, 1, 1]);
  assert.deepEqual(server.removed, ['10']);
  assert.deepEqual([...server.delivered], ['30|2012345678|2026-12-22']);
});

test('processRatingChanged: Discord가 거절한 채널은 건너뛰고 나머지는 보낸다', async () => {
  const server = fakeServer([
    { channelId: '10', nickname: 'A' },
    { channelId: '20', nickname: 'B' },
  ]);
  const { sender } = fakeSender({ '10': 'rejected' });

  const result = await processRatingChanged(change, server.api, sender, quiet);
  assert.deepEqual([result.sent, result.rejected], [1, 1]);
  assert.deepEqual([...server.delivered], ['20|2012345678|2026-12-22']);
});

test('processRatingChanged: 보낸 뒤 기록이 실패해도 던지지 않아 같은 알림을 다시 보내지 않는다', async () => {
  const server = fakeServer([{ channelId: '10', nickname: 'A' }]);
  const fake = fakeSender();

  // 한 번 실패는 다시 해서 기록한다
  server.failPosts(1);
  const once = await processRatingChanged(
    change,
    server.api,
    fake.sender,
    quiet,
  );
  assert.deepEqual([once.sent, once.unrecorded], [1, 0]);
  assert.deepEqual([...server.delivered], ['10|2012345678|2026-12-22']);

  // 계속 실패하면 기록 실패로 세고 넘어간다
  const other = { ...change, runDate: '2026-12-23' };
  server.failPosts(2);
  const failed = await processRatingChanged(
    other,
    server.api,
    fake.sender,
    quiet,
  );
  assert.deepEqual([failed.sent, failed.unrecorded], [1, 1]);
  assert.equal(fake.sent.length, 2);
});

test('processRatingChanged: 3% 미만이면 server를 부르지 않는다', async () => {
  let calls = 0;
  const api = new ApiClient({
    baseUrl: 'http://api.test',
    botApiKey: 'k',
    fetch: (async () => {
      calls++;
      return new Response('[]');
    }) as typeof fetch,
  });
  const result = await processRatingChanged(
    { ...change, wn8: 1810 },
    api,
    fakeSender().sender,
    quiet,
  );
  assert.equal(result.belowThreshold, true);
  assert.equal(calls, 0);
});

test('handleValue: server가 잠시 실패하면 다시 해서 보낸다', async () => {
  const server = fakeServer([{ channelId: '10', nickname: 'Sloth' }]);
  const { sender, sent } = fakeSender();
  server.failNext(2);

  const done = await handleValue(
    JSON.stringify(change),
    { api: server.api, sender, logger: quiet },
    new AbortController().signal,
    1,
  );
  assert.equal(done, true);
  assert.equal(sent.length, 1);
});

test('handleValue: 형식이 틀린 메시지는 커밋해 건너뛰고, 종료 신호면 커밋하지 않는다', async () => {
  const server = fakeServer([{ channelId: '10', nickname: 'Sloth' }]);
  const { sender } = fakeSender({ '10': 'throw' });
  assert.equal(
    await handleValue(
      'nope',
      { api: server.api, sender, logger: quiet },
      new AbortController().signal,
    ),
    true,
  );

  const controller = new AbortController();
  setTimeout(() => controller.abort(), 20);
  const done = await handleValue(
    JSON.stringify(change),
    { api: server.api, sender, logger: quiet },
    controller.signal,
    5,
  );
  assert.equal(done, false);
});
