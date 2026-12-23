import { REST, Routes } from 'discord.js';
import { alertCommandDefinition } from './commands/alert.ts';
import { commandDefinitions } from './commands/rating.ts';
import { loadConfig } from './config.ts';

/**
 * 슬래시 커맨드를 Discord에 등록한다. 커맨드 정의가 바뀔 때만 실행하면 된다.
 * GUILD_ID가 있으면 그 서버에만 등록(즉시 반영), 없으면 전역 등록(반영까지 시간이 걸릴 수 있다).
 */
async function deploy(): Promise<void> {
  const config = loadConfig();
  const rest = new REST().setToken(config.token);
  const body = [...commandDefinitions(), alertCommandDefinition()];

  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);

  const result = (await rest.put(route, { body })) as unknown[];
  const scope = config.guildId ? `서버 ${config.guildId}` : '전역';
  console.log(`${scope}에 커맨드 ${result.length}개를 등록했습니다`);
}

deploy().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
