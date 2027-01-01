import {
  Consumer,
  MessagesStreamFallbackModes,
  MessagesStreamModes,
  stringDeserializers,
} from '@platformatic/kafka';
import type { ApiClient } from '../api/client.ts';
import { processRatingChanged, type ProcessLogger } from './processor.ts';
import { parseRatingChanged } from './rating-changed.ts';
import type { AlertSender } from './sender.ts';

export const RATING_CHANGED_TOPIC = 'wn8.rating.changed';
/** 이 그룹 이름으로 커밋된 오프셋부터 읽는다. 바꾸면 처음부터 다시 읽는다 */
export const CONSUMER_GROUP = 'slothgg-discord-bot';

const MAX_BACKOFF_MS = 60_000;

export interface AlertConsumerOptions {
  brokers: string[];
  api: ApiClient;
  sender: AlertSender;
  logger: ProcessLogger;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

/**
 * 메시지 값을 처리한다. 성공하거나 건너뛸 메시지면 true(커밋해도 됨),
 * 처리 중에 종료 신호를 받으면 false(커밋하지 않음).
 * server나 Discord가 실패하면 1초부터 두 배씩, 최대 60초 간격으로 계속 다시 해 본다.
 * 메시지를 버리지 않고 기다리는 것은 뒤의 알림도 같은 이유로 실패할 것이기 때문이다.
 */
export async function handleValue(
  value: string,
  options: Omit<AlertConsumerOptions, 'brokers'>,
  signal: AbortSignal,
  backoffMs = 1000,
): Promise<boolean> {
  const { api, sender, logger } = options;
  const change = parseRatingChanged(value);
  if (!change) {
    logger.error(
      `형식이 맞지 않는 알림 메시지를 건너뜁니다: ${value.slice(0, 200)}`,
    );
    return true;
  }

  let wait = backoffMs;
  while (!signal.aborted) {
    try {
      const result = await processRatingChanged(change, api, sender, logger);
      if (
        result.sent ||
        result.removed ||
        result.forbidden ||
        result.rejected
      ) {
        logger.info(
          `${change.accountId} ${change.runDate}: 보냄 ${result.sent}, 이미 보냄 ${result.skipped}, 등록 지움 ${result.removed}, 권한 없음 ${result.forbidden}, 거절 ${result.rejected}, 기록 실패 ${result.unrecorded}`,
        );
      }
      return true;
    } catch (err) {
      logger.error(
        `${change.accountId} ${change.runDate} 알림 처리 실패, ${wait / 1000}초 뒤 다시 합니다: ${String(err)}`,
      );
      await sleep(wait, signal);
      wait = Math.min(wait * 2, MAX_BACKOFF_MS);
    }
  }
  return false;
}

/** wn8.rating.changed를 구독해 등록된 채널로 알린다. 돌려준 함수를 부르면 멈춘다 */
export async function startAlertConsumer(
  options: AlertConsumerOptions,
): Promise<() => Promise<void>> {
  const consumer = new Consumer({
    groupId: CONSUMER_GROUP,
    clientId: 'slothgg-discord-bot',
    bootstrapBrokers: options.brokers,
    deserializers: stringDeserializers,
  });
  const controller = new AbortController();

  const stream = await consumer.consume({
    topics: [RATING_CHANGED_TOPIC],
    mode: MessagesStreamModes.COMMITTED,
    // 처음 뜰 때는 토픽 보관 기간(7일) 안의 메시지부터 읽는다. 이미 보낸 알림은 server 기록으로 건너뛴다
    fallbackMode: MessagesStreamFallbackModes.EARLIEST,
    autocommit: false,
  });

  const loop = (async () => {
    try {
      for await (const message of stream) {
        const done = await handleValue(
          message.value ?? '',
          options,
          controller.signal,
        );
        if (!done) break;
        await message.commit();
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        // 알림만 조용히 멈추지 않도록 프로세스를 끝내 재시작에 맡긴다
        options.logger.error(`알림 구독이 멈춰 종료합니다: ${String(err)}`);
        process.exit(1);
      }
    }
  })();

  options.logger.info(
    `${RATING_CHANGED_TOPIC} 구독을 시작했습니다 (그룹 ${CONSUMER_GROUP})`,
  );

  return async () => {
    controller.abort();
    await stream.close().catch(() => {});
    await loop;
    await consumer.close(true).catch(() => {});
  };
}
