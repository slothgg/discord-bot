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
 * rejected: 그 밖의 4xx(잘못된 요청 등). 다시 보내도 같으므로 이번 알림만 건너뛴다
 * 그 밖의 실패(네트워크, Discord 5xx, 429 등)는 던져서 메시지를 다시 처리하게 한다
 */
export type SendResult = 'sent' | 'gone' | 'forbidden' | 'rejected';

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
  // 4xx는 다시 보내도 실패한다. 무한 재처리로 파티션이 막히지 않게 건너뛴다(429는 다시 해 볼 만하다)
  if (err.status >= 400 && err.status < 500 && err.status !== 429) {
    return 'rejected';
  }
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
