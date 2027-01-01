import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { ApiClient } from '../api/client.ts';
import {
  ALERT_MESSAGE,
  alertCommandDefinition,
  handleAlertCommand,
  type AlertInteraction,
} from './alert.ts';

interface Call {
  method: string;
  path: string;
  key: string | null;
  body?: unknown;
}

type Route = (call: Call) => { status: number; body?: unknown };

function fakeApi(route: Route, botApiKey: string | null = 'bot-key') {
  const calls: Call[] = [];
  const api = new ApiClient({
    baseUrl: 'http://api.test',
    timeoutMs: 1000,
    botApiKey: botApiKey ?? undefined,
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      const call: Call = {
        method: init?.method ?? 'GET',
        path: url.pathname + url.search,
        key: headers.get('x-bot-key'),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const res = route(call);
      return new Response(
        res.body === undefined ? '' : JSON.stringify(res.body),
        { status: res.status },
      );
    }) as typeof fetch,
  });
  return { api, calls };
}

function fakeInteraction(
  subcommand: string,
  nickname = '',
  options: {
    canSend?: boolean;
    guildId?: string | null;
    thread?: boolean;
  } = {},
) {
  const events: { type: string; content?: string; flags?: number }[] = [];
  const interaction: AlertInteraction = {
    commandName: 'alert',
    guildId: options.guildId === undefined ? '111' : options.guildId,
    channelId: '222',
    user: { id: '333' },
    appPermissions: {
      has: (permissions) => {
        assert.ok(
          permissions.includes(
            options.thread
              ? PermissionFlagsBits.SendMessagesInThreads
              : PermissionFlagsBits.SendMessages,
          ),
        );
        return options.canSend ?? true;
      },
    },
    channel: { isThread: () => options.thread ?? false },
    options: {
      getSubcommand: () => subcommand,
      getString: () => nickname,
    },
    reply: async (o) => {
      events.push({ type: 'reply', ...o });
    },
    deferReply: async (o) => {
      events.push({ type: 'defer', ...o });
    },
    editReply: async (o) => {
      events.push({ type: 'edit', ...o });
    },
  };
  return { interaction, events };
}

const logger = { error: () => {} };
const user = {
  id: 1,
  username: 'Sloth',
  userWarId: 2012345678,
  clanWarId: null,
};

test('등록: 유저를 찾아 봇 키로 등록하고 본인에게만 알린다', async () => {
  const { api, calls } = fakeApi((call) => {
    if (call.path === '/users/sloth') return { status: 200, body: user };
    return {
      status: 201,
      body: { created: true, subscription: {} },
    };
  });
  const { interaction, events } = fakeInteraction('add', 'sloth');

  await handleAlertCommand(interaction, api, logger);

  assert.deepEqual(calls[1], {
    method: 'POST',
    path: '/alerts/subscriptions',
    key: 'bot-key',
    body: {
      guildId: '111',
      channelId: '222',
      accountId: '2012345678',
      nickname: 'Sloth',
      createdBy: '333',
    },
  });
  // 유저 조회에는 봇 키를 붙이지 않는다
  assert.equal(calls[0].key, null);
  assert.equal(events[0].type, 'defer');
  assert.equal(events[0].flags, MessageFlags.Ephemeral);
  assert.match(events[1].content!, /\*\*Sloth\*\*의 WN8이 직전보다 3%/);
  assert.ok(events[1].content!.includes(ALERT_MESSAGE.DAILY_NOTE));
});

test('등록: 이미 있으면 그렇게 알린다', async () => {
  const { api } = fakeApi((call) =>
    call.method === 'GET'
      ? { status: 200, body: user }
      : { status: 201, body: { created: false, subscription: {} } },
  );
  const { interaction, events } = fakeInteraction('add', 'Sloth');
  await handleAlertCommand(interaction, api, logger);
  assert.match(events[1].content!, /이미 이 채널에 등록/);
});

test('등록: 앞부분만 같은 다른 유저가 오면 등록하지 않는다', async () => {
  const { api, calls } = fakeApi(() => ({
    status: 200,
    body: { ...user, username: 'Sloth_123' },
  }));
  const { interaction, events } = fakeInteraction('add', 'Sloth');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(calls.length, 1);
  assert.equal(events[1].content, ALERT_MESSAGE.NICKNAME_NOT_FOUND);
});

test('등록: 없는 닉네임은 404 메시지', async () => {
  const { api } = fakeApi(() => ({ status: 404 }));
  const { interaction, events } = fakeInteraction('add', 'nobody');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(events[1].content, ALERT_MESSAGE.NICKNAME_NOT_FOUND);
});

test('등록: 채널이 가득 차면 409 메시지', async () => {
  const { api } = fakeApi((call) =>
    call.method === 'GET' ? { status: 200, body: user } : { status: 409 },
  );
  const { interaction, events } = fakeInteraction('add', 'Sloth');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(events[1].content, ALERT_MESSAGE.CHANNEL_FULL);
});

test('등록: 봇이 채널에 보낼 수 없으면 API를 부르지 않는다', async () => {
  const { api, calls } = fakeApi(() => ({ status: 500 }));
  const { interaction, events } = fakeInteraction('add', 'Sloth', {
    canSend: false,
  });
  await handleAlertCommand(interaction, api, logger);
  assert.equal(calls.length, 0);
  assert.deepEqual(events, [
    {
      type: 'reply',
      content: ALERT_MESSAGE.MISSING_PERMISSION,
      flags: MessageFlags.Ephemeral,
    },
  ]);
});

test('등록: 봇 키가 설정되지 않으면 실패 메시지', async () => {
  const { api } = fakeApi(() => ({ status: 200, body: user }), null);
  const { interaction, events } = fakeInteraction('add', 'Sloth');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(events[1].content, ALERT_MESSAGE.FAILED);
});

test('잘못된 닉네임과 DM은 바로 거절한다', async () => {
  const { api, calls } = fakeApi(() => ({ status: 500 }));
  const bad = fakeInteraction('add', 'a b');
  await handleAlertCommand(bad.interaction, api, logger);
  assert.equal(bad.events[0].content, ALERT_MESSAGE.INVALID_NICKNAME);

  const dm = fakeInteraction('list', '', { guildId: null });
  await handleAlertCommand(dm.interaction, api, logger);
  assert.equal(dm.events[0].content, ALERT_MESSAGE.GUILD_ONLY);
  assert.equal(calls.length, 0);
});

test('해제: 저장된 닉네임으로 찾아 지운다', async () => {
  const { api, calls } = fakeApi((call) =>
    call.method === 'GET'
      ? {
          status: 200,
          body: [
            { accountId: 2012345678, nickname: 'Sloth', channelId: '222' },
          ],
        }
      : { status: 200, body: { deleted: true } },
  );
  const { interaction, events } = fakeInteraction('remove', 'SLOTH');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(calls[0].path, '/alerts/subscriptions?channelId=222');
  assert.deepEqual(
    { method: calls[1].method, path: calls[1].path, key: calls[1].key },
    {
      method: 'DELETE',
      path: '/alerts/subscriptions?channelId=222&accountId=2012345678',
      key: 'bot-key',
    },
  );
  assert.match(events[1].content!, /Sloth\*\*의 알림을 이 채널에서 껐습니다/);
});

test('해제: 등록되지 않은 닉네임', async () => {
  const { api, calls } = fakeApi(() => ({ status: 200, body: [] }));
  const { interaction, events } = fakeInteraction('remove', 'Sloth');
  await handleAlertCommand(interaction, api, logger);
  assert.equal(calls.length, 1);
  assert.equal(events[1].content, ALERT_MESSAGE.NOT_SUBSCRIBED);
});

test('목록', async () => {
  const empty = fakeApi(() => ({ status: 200, body: [] }));
  const a = fakeInteraction('list');
  await handleAlertCommand(a.interaction, empty.api, logger);
  assert.equal(a.events[1].content, ALERT_MESSAGE.EMPTY);

  const two = fakeApi(() => ({
    status: 200,
    body: [{ nickname: 'Alpha' }, { nickname: 'Bravo' }],
  }));
  const b = fakeInteraction('list');
  await handleAlertCommand(b.interaction, two.api, logger);
  assert.equal(b.events[1].content, '이 채널에 등록된 유저 2명: Alpha, Bravo');
});

test('커맨드 정의: 채널 관리 권한, 서버에서만, 서브커맨드 3개', () => {
  const def = alertCommandDefinition();
  assert.equal(def.name, 'alert');
  assert.equal(def.name_localizations?.ko, '알림');
  assert.equal(
    def.default_member_permissions,
    String(PermissionFlagsBits.ManageChannels),
  );
  assert.deepEqual(def.contexts, [0]);
  assert.deepEqual(
    def.options?.map((o) => o.name),
    ['add', 'remove', 'list'],
  );
});

test('등록: 스레드에서는 스레드에서 메시지 보내기 권한을 본다', async () => {
  const { api } = fakeApi((call) =>
    call.method === 'GET'
      ? { status: 200, body: user }
      : { status: 201, body: { created: true, subscription: {} } },
  );
  const { interaction, events } = fakeInteraction('add', 'Sloth', {
    thread: true,
  });
  await handleAlertCommand(interaction, api, logger);
  assert.match(events[1].content!, /\*\*Sloth\*\*의 WN8이/);
});

test('등록: 스레드 권한이 없으면 등록하지 않는다', async () => {
  const { api, calls } = fakeApi(() => ({ status: 200, body: user }));
  const { interaction, events } = fakeInteraction('add', 'Sloth', {
    thread: true,
    canSend: false,
  });
  await handleAlertCommand(interaction, api, logger);
  assert.equal(calls.length, 0);
  assert.equal(events[0].content, ALERT_MESSAGE.MISSING_PERMISSION);
});
