import {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import { ApiError, type ApiClient } from '../api/client.ts';
import {
  NICKNAME_MAX,
  NICKNAME_MIN,
  isValidNickname,
} from '../rating/nickname.ts';
import type { Logger } from './rating.ts';

export const ALERT_COMMAND = 'alert';

/** 알림을 보내려면 봇에게 그 채널에서 필요한 권한 */
export const REQUIRED_CHANNEL_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];

/** 스레드에서는 메시지 보내기 대신 스레드에서 메시지 보내기 권한이 필요하다 */
export const REQUIRED_THREAD_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.EmbedLinks,
];

export const ALERT_MESSAGE = {
  GUILD_ONLY: '서버 채널에서만 쓸 수 있습니다.',
  INVALID_NICKNAME: '닉네임은 영문, 숫자, 밑줄로 된 3~24자여야 합니다.',
  NICKNAME_NOT_FOUND: '없는 닉네임입니다. 닉네임 전체를 정확히 입력해 주세요.',
  MISSING_PERMISSION:
    '봇이 이 채널에 메시지를 보낼 수 없습니다. 봇에게 채널 보기, 메시지 보내기(스레드라면 스레드에서 메시지 보내기), 링크 첨부 권한을 주세요.',
  CHANNEL_FULL: '이 채널에는 더 등록할 수 없습니다(채널당 50명).',
  NOT_SUBSCRIBED: '이 채널에 등록되지 않은 닉네임입니다.',
  EMPTY: '이 채널에 등록된 유저가 없습니다.',
  FAILED: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  DAILY_NOTE:
    'WN8은 매일 아침 한 번 계산하므로, 다음 계산부터 바뀐 만큼 알립니다.',
} as const;

export function alertCommandDefinition(): RESTPostAPIChatInputApplicationCommandsJSONBody {
  return new SlashCommandBuilder()
    .setName(ALERT_COMMAND)
    .setNameLocalizations({ ko: '알림' })
    .setDescription('이 채널의 WN8 변화 알림을 관리합니다')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setNameLocalizations({ ko: '등록' })
        .setDescription(
          '유저의 WN8이 직전보다 3% 이상 바뀌면 이 채널로 알립니다',
        )
        .addStringOption((option) =>
          option
            .setName('nickname')
            .setNameLocalizations({ ko: '닉네임' })
            .setDescription('World of Tanks 닉네임')
            .setRequired(true)
            .setMinLength(NICKNAME_MIN)
            .setMaxLength(NICKNAME_MAX),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setNameLocalizations({ ko: '해제' })
        .setDescription('이 채널에서 유저의 알림을 끕니다')
        .addStringOption((option) =>
          option
            .setName('nickname')
            .setNameLocalizations({ ko: '닉네임' })
            .setDescription('등록한 닉네임')
            .setRequired(true)
            .setMinLength(NICKNAME_MIN)
            .setMaxLength(NICKNAME_MAX),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('list')
        .setNameLocalizations({ ko: '목록' })
        .setDescription('이 채널에 등록된 유저를 봅니다'),
    )
    .toJSON();
}

/** 핸들러가 쓰는 인터랙션 기능만 추린 것. 테스트에서 가짜로 대신할 수 있다 */
export interface AlertInteraction {
  commandName: string;
  guildId: string | null;
  channelId: string | null;
  user: { id: string };
  appPermissions: { has(permissions: bigint[]): boolean } | null;
  channel: { isThread(): boolean } | null;
  options: {
    getSubcommand(): string;
    getString(name: string, required: true): string;
  };
  reply(options: {
    content: string;
    flags: MessageFlags.Ephemeral;
  }): Promise<unknown>;
  deferReply(options: { flags: MessageFlags.Ephemeral }): Promise<unknown>;
  editReply(options: { content: string }): Promise<unknown>;
}

export function isAlertCommand(commandName: string): boolean {
  return commandName === ALERT_COMMAND;
}

const sameNickname = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

/** 응답은 모두 명령을 쓴 사람에게만 보인다 */
export async function handleAlertCommand(
  interaction: AlertInteraction,
  api: ApiClient,
  logger: Logger,
): Promise<void> {
  const { guildId, channelId } = interaction;
  if (!guildId || !channelId) {
    await interaction.reply({
      content: ALERT_MESSAGE.GUILD_ONLY,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const subcommand = interaction.options.getSubcommand();
  let nickname = '';
  if (subcommand !== 'list') {
    nickname = interaction.options.getString('nickname', true).trim();
    if (!isValidNickname(nickname)) {
      await interaction.reply({
        content: ALERT_MESSAGE.INVALID_NICKNAME,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  // 등록할 채널에 봇이 알림을 보낼 수 있는지 먼저 본다
  if (
    subcommand === 'add' &&
    !interaction.appPermissions?.has(
      interaction.channel?.isThread()
        ? REQUIRED_THREAD_PERMISSIONS
        : REQUIRED_CHANNEL_PERMISSIONS,
    )
  ) {
    await interaction.reply({
      content: ALERT_MESSAGE.MISSING_PERMISSION,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // 닉네임 조회는 Wargaming API를 거쳐 3초를 넘길 수 있다
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    let content: string;
    if (subcommand === 'add') {
      content = await add(
        api,
        guildId,
        channelId,
        interaction.user.id,
        nickname,
      );
    } else if (subcommand === 'remove') {
      content = await remove(api, channelId, nickname);
    } else {
      content = await list(api, channelId);
    }
    await interaction.editReply({ content });
  } catch (err) {
    if (err instanceof ApiError && err.notFound) {
      await interaction.editReply({
        content: ALERT_MESSAGE.NICKNAME_NOT_FOUND,
      });
      return;
    }
    if (err instanceof ApiError && err.conflict) {
      await interaction.editReply({ content: ALERT_MESSAGE.CHANNEL_FULL });
      return;
    }
    logger.error(`/알림 ${subcommand} ${nickname} 실패: ${String(err)}`);
    await interaction.editReply({ content: ALERT_MESSAGE.FAILED });
  }
}

async function add(
  api: ApiClient,
  guildId: string,
  channelId: string,
  createdBy: string,
  nickname: string,
): Promise<string> {
  const user = await api.getUser(nickname);
  // server는 앞부분만 같은 닉네임을 돌려줄 수 있다. 다른 유저를 등록하지 않도록 똑같을 때만 받는다
  if (!sameNickname(user.username, nickname)) {
    return ALERT_MESSAGE.NICKNAME_NOT_FOUND;
  }

  const result = await api.subscribe({
    guildId,
    channelId,
    accountId: String(user.userWarId),
    nickname: user.username,
    createdBy,
  });
  const head = result.created
    ? `**${user.username}**의 WN8이 직전보다 3% 이상 바뀌면 이 채널로 알립니다.`
    : `**${user.username}**은(는) 이미 이 채널에 등록되어 있습니다.`;
  return `${head}\n${ALERT_MESSAGE.DAILY_NOTE}`;
}

async function remove(
  api: ApiClient,
  channelId: string,
  nickname: string,
): Promise<string> {
  // 등록할 때 저장한 닉네임으로 찾는다. Wargaming API를 부르지 않는다
  const subscriptions = await api.subscriptionsOfChannel(channelId);
  const target = subscriptions.find((s) => sameNickname(s.nickname, nickname));
  if (!target) {
    return ALERT_MESSAGE.NOT_SUBSCRIBED;
  }
  await api.unsubscribe(channelId, target.accountId);
  return `**${target.nickname}**의 알림을 이 채널에서 껐습니다.`;
}

async function list(api: ApiClient, channelId: string): Promise<string> {
  const subscriptions = await api.subscriptionsOfChannel(channelId);
  if (subscriptions.length === 0) {
    return ALERT_MESSAGE.EMPTY;
  }
  const names = subscriptions.map((s) => s.nickname).join(', ');
  return `이 채널에 등록된 유저 ${subscriptions.length}명: ${names}`;
}
