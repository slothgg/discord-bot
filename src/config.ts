export interface BotConfig {
  token: string;
  clientId: string;
  guildId?: string;
  apiRoute: string;
  /** 알림 등록 API용. 비어 있으면 /알림 커맨드는 실패 메시지를 보낸다 */
  botApiKey?: string;
  /** wn8.rating.changed를 읽을 브로커. 비어 있으면 알림을 보내지 않는다 */
  kafkaBrokers: string[];
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`환경 변수 ${name}이(가) 비어 있습니다`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  return {
    token: required(env, 'TOKEN'),
    clientId: required(env, 'CLIENT_ID'),
    guildId: env.GUILD_ID?.trim() || undefined,
    apiRoute: required(env, 'API_ROUTE'),
    botApiKey: env.BOT_API_KEY?.trim() || undefined,
    kafkaBrokers: (env.KAFKA_BROKERS ?? '')
      .split(',')
      .map((broker) => broker.trim())
      .filter(Boolean),
  };
}
