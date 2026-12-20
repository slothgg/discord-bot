export interface BotConfig {
  token: string;
  clientId: string;
  guildId?: string;
  apiRoute: string;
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
  };
}
