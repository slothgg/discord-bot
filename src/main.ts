import { Client, Events, GatewayIntentBits } from 'discord.js';
import { ApiClient } from './api/client.ts';
import { handleAlertCommand, isAlertCommand } from './commands/alert.ts';
import { handleRatingCommand, isRatingCommand } from './commands/rating.ts';
import { loadConfig } from './config.ts';
import { startAlertConsumer } from './alert/consumer.ts';
import { DiscordSender } from './alert/sender.ts';

const logger = {
  info: (message: string) => console.log(`[info] ${message}`),
  error: (message: string) => console.error(`[error] ${message}`),
};

async function main(): Promise<void> {
  const config = loadConfig();
  const api = new ApiClient({
    baseUrl: config.apiRoute,
    botApiKey: config.botApiKey,
  });

  // 슬래시 커맨드만 쓰므로 메시지 내용 인텐트는 필요 없다
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  let stopConsumer: (() => Promise<void>) | null = null;

  client.once(Events.ClientReady, (ready) => {
    logger.info(`${ready.user.tag}로 로그인했습니다`);
    if (config.kafkaBrokers.length === 0 || !config.botApiKey) {
      logger.info(
        'KAFKA_BROKERS나 BOT_API_KEY가 비어 있어 WN8 변화 알림은 보내지 않습니다',
      );
      return;
    }
    // 로그인한 뒤에 구독해야 채널로 보낼 수 있다
    startAlertConsumer({
      brokers: config.kafkaBrokers,
      api,
      sender: new DiscordSender(ready),
      logger,
    })
      .then((stop) => {
        stopConsumer = stop;
      })
      .catch((err: unknown) => {
        logger.error(`알림 구독을 시작하지 못해 종료합니다: ${String(err)}`);
        process.exit(1);
      });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) {
      return;
    }
    try {
      if (isRatingCommand(interaction.commandName)) {
        await handleRatingCommand(interaction, api, logger);
      } else if (isAlertCommand(interaction.commandName)) {
        await handleAlertCommand(interaction, api, logger);
      }
    } catch (err) {
      // 응답 자체가 실패한 경우(토큰 만료 등). 봇은 계속 돈다
      logger.error(`/${interaction.commandName} 응답 실패: ${String(err)}`);
    }
  });

  const shutdown = () => {
    logger.info('종료합니다');
    void (stopConsumer?.() ?? Promise.resolve())
      .then(() => client.destroy())
      .finally(() => process.exit(process.exitCode ?? 0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await client.login(config.token);
}

main().catch((err: unknown) => {
  logger.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
