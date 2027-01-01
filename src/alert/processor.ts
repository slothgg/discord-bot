import type { ApiClient } from '../api/client.ts';
import {
  ratingChangedEmbed,
  shouldAlert,
  type RatingChanged,
} from './rating-changed.ts';
import type { AlertSender } from './sender.ts';

export interface ProcessLogger {
  info(message: string): void;
  error(message: string): void;
}

export interface ProcessResult {
  /** 3% 미만이라 건너뜀 */
  belowThreshold: boolean;
  sent: number;
  /** 이미 보낸 채널 */
  skipped: number;
  /** 채널이 없어져 등록을 지움 */
  removed: number;
  /** 권한이 없어 이번에 못 보냄 */
  forbidden: number;
  /** Discord가 요청을 거절해(4xx) 이번에 못 보냄 */
  rejected: number;
  /** 보냈지만 server에 기록하지 못함 */
  unrecorded: number;
}

/**
 * 알림 하나를 등록된 채널마다 보낸다. 채널마다 보낸 뒤 바로 기록하므로,
 * 중간에 실패해 메시지를 다시 처리해도 이미 보낸 채널에는 다시 보내지 않는다.
 * server나 Discord가 일시적으로 실패하면 던진다. 오프셋은 커밋하지 말고 다시 처리해야 한다.
 */
export async function processRatingChanged(
  change: RatingChanged,
  api: ApiClient,
  sender: AlertSender,
  logger: ProcessLogger,
): Promise<ProcessResult> {
  const result: ProcessResult = {
    belowThreshold: false,
    sent: 0,
    skipped: 0,
    removed: 0,
    forbidden: 0,
    rejected: 0,
    unrecorded: 0,
  };
  if (!shouldAlert(change)) {
    result.belowThreshold = true;
    return result;
  }

  const subscriptions = await api.subscriptionsOfAccount(change.accountId);
  if (subscriptions.length === 0) return result;

  const sent = new Set(
    await api.sentChannels(change.accountId, change.runDate),
  );

  for (const subscription of subscriptions) {
    if (sent.has(subscription.channelId)) {
      result.skipped++;
      continue;
    }
    const outcome = await sender.send(
      subscription.channelId,
      ratingChangedEmbed(subscription.nickname, change),
    );
    if (outcome === 'sent') {
      result.sent++;
      // 이미 보냈으므로 기록 실패로 던지면 다시 처리할 때 같은 알림이 또 간다. 한 번 더 해 보고 안 되면 넘어간다
      if (!(await recordOnce(api, subscription.channelId, change, logger))) {
        result.unrecorded++;
      }
    } else if (outcome === 'gone') {
      logger.info(
        `채널 ${subscription.channelId}이(가) 없어 ${subscription.nickname} 알림 등록을 지웁니다`,
      );
      await api.unsubscribe(subscription.channelId, change.accountId);
      result.removed++;
    } else if (outcome === 'rejected') {
      logger.error(
        `Discord가 채널 ${subscription.channelId}로 보낸 ${subscription.nickname} 알림을 거절해 건너뜁니다`,
      );
      result.rejected++;
    } else {
      logger.error(
        `채널 ${subscription.channelId}에 보낼 권한이 없어 ${subscription.nickname} 알림을 건너뜁니다`,
      );
      result.forbidden++;
    }
  }
  return result;
}

async function recordOnce(
  api: ApiClient,
  channelId: string,
  change: RatingChanged,
  logger: ProcessLogger,
): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await api.recordDelivery(channelId, change.accountId, change.runDate);
      return true;
    } catch (err) {
      if (attempt === 2) {
        logger.error(
          `채널 ${channelId}에 보낸 ${change.accountId} ${change.runDate} 알림을 기록하지 못했습니다: ${String(err)}`,
        );
      }
    }
  }
  return false;
}
