import {
  MessageFlags,
  SlashCommandBuilder,
  type APIEmbed,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import { ApiError, type ApiClient } from '../api/client.ts';
import type { Clan, User } from '../api/types.ts';
import {
  ratingEmbed,
  recentEmbed,
  type RecentPeriod,
} from '../rating/embed.ts';
import {
  NICKNAME_MAX,
  NICKNAME_MIN,
  isValidNickname,
} from '../rating/nickname.ts';

export const MESSAGE = {
  INVALID_NICKNAME: '닉네임은 영문, 숫자, 밑줄로 된 3~24자여야 합니다.',
  NICKNAME_NOT_FOUND: '없는 닉네임입니다.',
  LOOKUP_FAILED: '전적을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
} as const;

const OPTION = 'nickname';

type Kind = 'rating' | RecentPeriod;

interface CommandSpec {
  name: string;
  nameKo: string;
  description: string;
  kind: Kind;
}

const SPECS: CommandSpec[] = [
  {
    name: 'rating',
    nameKo: '레이팅',
    description: '유저의 전체 레이팅을 조회합니다',
    kind: 'rating',
  },
  {
    name: 'recent1000',
    nameKo: '라천배',
    description: '유저의 최근 1000판 레이팅을 조회합니다',
    kind: 'recent1000',
  },
  {
    name: 'recent24h',
    nameKo: '24시간',
    description: '유저의 최근 24시간 레이팅을 조회합니다',
    kind: 'recent24hr',
  },
];

/** Discord에 등록할 커맨드 정의 */
export function commandDefinitions(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return SPECS.map((spec) =>
    new SlashCommandBuilder()
      .setName(spec.name)
      .setNameLocalizations({ ko: spec.nameKo })
      .setDescription(spec.description)
      .addStringOption((option) =>
        option
          .setName(OPTION)
          .setNameLocalizations({ ko: '닉네임' })
          .setDescription('World of Tanks 닉네임')
          .setRequired(true)
          .setMinLength(NICKNAME_MIN)
          .setMaxLength(NICKNAME_MAX),
      )
      .toJSON(),
  );
}

/** 핸들러가 쓰는 인터랙션 기능만 추린 것. 테스트에서 가짜로 대신할 수 있다 */
export interface RatingInteraction {
  commandName: string;
  options: { getString(name: string, required: true): string };
  reply(options: {
    content: string;
    flags: MessageFlags.Ephemeral;
  }): Promise<unknown>;
  deferReply(): Promise<unknown>;
  editReply(options: {
    content?: string;
    embeds?: APIEmbed[];
  }): Promise<unknown>;
}

export interface Logger {
  error(message: string): void;
}

export function isRatingCommand(commandName: string): boolean {
  return SPECS.some((spec) => spec.name === commandName);
}

/** 클랜이 없거나 클랜 조회가 실패해도 전적은 보여준다 */
async function findClan(
  api: ApiClient,
  user: User,
  logger: Logger,
): Promise<Clan | null> {
  if (!user.clanWarId) {
    return null;
  }
  try {
    return await api.getClan(user.clanWarId);
  } catch (err) {
    logger.error(`클랜 조회 실패 (${user.clanWarId}): ${String(err)}`);
    return null;
  }
}

export async function handleRatingCommand(
  interaction: RatingInteraction,
  api: ApiClient,
  logger: Logger,
): Promise<void> {
  const spec = SPECS.find((s) => s.name === interaction.commandName);
  if (!spec) {
    return;
  }

  const nickname = interaction.options.getString(OPTION, true).trim();
  if (!isValidNickname(nickname)) {
    await interaction.reply({
      content: MESSAGE.INVALID_NICKNAME,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // /stats는 Wargaming API를 거쳐 3초를 넘기기 쉬우므로 먼저 응답을 미룬다
  await interaction.deferReply();

  let user: Awaited<ReturnType<ApiClient['getUser']>>;
  try {
    user = await api.getUser(nickname);
  } catch (err) {
    // 404는 닉네임 조회에서 난 것만 "없는 닉네임"이다. 전적 조회의 404는 조회 실패로 본다
    if (err instanceof ApiError && err.notFound) {
      await interaction.editReply({ content: MESSAGE.NICKNAME_NOT_FOUND });
      return;
    }
    logger.error(`/${spec.name} ${nickname} 실패: ${String(err)}`);
    await interaction.editReply({ content: MESSAGE.LOOKUP_FAILED });
    return;
  }

  try {
    const clan = await findClan(api, user, logger);

    let embed: APIEmbed;
    if (spec.kind === 'rating') {
      embed = ratingEmbed(user, clan, await api.getStats(user.userWarId));
    } else {
      const recent = await api.getRecentStats(user.userWarId);
      const stats =
        spec.kind === 'recent1000'
          ? recent.rating?.recent1000battles
          : recent.rating?.recent24hr;
      embed = recentEmbed(user, clan, spec.kind, stats);
    }

    await interaction.editReply({ embeds: [embed] });
  } catch (err) {
    logger.error(`/${spec.name} ${nickname} 실패: ${String(err)}`);
    await interaction.editReply({ content: MESSAGE.LOOKUP_FAILED });
  }
}
