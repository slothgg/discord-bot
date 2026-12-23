import {
  DiscordAPIError,
  RESTJSONErrorCodes,
  type APIEmbed,
  type Client,
} from 'discord.js';

/**
 * sent: 보냄
 * gone: 채널이 없어짐. 등록을 지운다
 * forbidden: 봇이 채널을 볼 수 없거나 권한이 없음. 이번 알림만 건너뛴다
 * 그 밖의 실패(네트워크, Discord 5xx 등)는 던져서 메시지를 다시 처리하게 한다
 */
export type SendResult = 'sent' | 'gone' | 'forbidden';

export interface AlertSender {
  send(channelId: string, embed: APIEmbed): Promise<SendResult>;
}

const GONE = new Set<number>([RESTJSONErrorCodes.UnknownChannel]);
const FORBIDDEN = new Set<number>([
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.MissingPermissions,
  RESTJSONErrorCodes.CannotSendMessagesToThisUser,
]);

/** Discord 오류 코드를 SendResult로 바꾼다. 다시 해 볼 오류면 null */
export function classifyDiscordError(err: unknown): SendResult | null {
  if (!(err instanceof DiscordAPIError) || typeof err.code !== 'number') {
    return null;
  }
  if (GONE.has(err.code)) return 'gone';
  if (FORBIDDEN.has(err.code)) return 'forbidden';
  return null;
}

export class DiscordSender implements AlertSender {
  private readonly client: Client;

  constructor(client: Client) {
    this.client = client;
  }

  async send(channelId: string, embed: APIEmbed): Promise<SendResult> {
    try {
      const channel = await this.client.channels.fetch(channelId);
      if (!channel) return 'gone';
      if (!channel.isSendable()) return 'forbidden';
      await channel.send({ embeds: [embed] });
      return 'sent';
    } catch (err) {
      const result = classifyDiscordError(err);
      if (result) return result;
      throw err;
    }
  }
}
