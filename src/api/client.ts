import type {
  AlertSubscription,
  Clan,
  NewAlertSubscription,
  RecentStatsResponse,
  Stats,
  SubscribeResult,
  User,
} from './types.ts';

/** server/api가 2xx가 아닌 응답을 주거나 응답하지 않을 때 */
export class ApiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }

  get notFound(): boolean {
    return this.status === 404;
  }

  get conflict(): boolean {
    return this.status === 409;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** 요청 하나의 제한 시간. /stats는 Wargaming API를 거치므로 넉넉히 둔다 */
  timeoutMs?: number;
  /** /alerts/subscriptions를 부를 때 x-bot-key 헤더로 보낸다. server의 BOT_API_KEY와 같아야 한다 */
  botApiKey?: string;
  fetch?: typeof fetch;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  /** 봇 키를 붙인다 */
  bot?: boolean;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly botApiKey?: string;

  constructor(options: ApiClientOptions) {
    this.botApiKey = options.botApiKey;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchFn = options.fetch ?? fetch;
  }

  /** 유저를 조회한다. server는 이때 유저 행을 만들므로 /stats보다 먼저 불러야 한다 */
  getUser(username: string): Promise<User> {
    return this.get(`/users/${encodeURIComponent(username)}`);
  }

  getClan(clanWarId: number): Promise<Clan> {
    return this.get(`/clans/${clanWarId}`);
  }

  getStats(userWarId: number): Promise<Stats> {
    return this.get(`/stats?userWargamingId=${userWarId}`);
  }

  getRecentStats(userWarId: number): Promise<RecentStatsResponse> {
    return this.get(`/stats/recent?userWargamingId=${userWarId}`);
  }

  /** 채널에 WN8 변화 알림을 등록한다. 이미 있으면 created=false */
  subscribe(subscription: NewAlertSubscription): Promise<SubscribeResult> {
    return this.request('/alerts/subscriptions', {
      method: 'POST',
      body: subscription,
      bot: true,
    });
  }

  async unsubscribe(channelId: string, accountId: number): Promise<boolean> {
    const result = await this.request<{ deleted: boolean }>(
      `/alerts/subscriptions?channelId=${channelId}&accountId=${accountId}`,
      { method: 'DELETE', bot: true },
    );
    return result.deleted;
  }

  subscriptionsOfChannel(channelId: string): Promise<AlertSubscription[]> {
    return this.request(`/alerts/subscriptions?channelId=${channelId}`, {
      bot: true,
    });
  }

  /** 계정을 등록한 채널들 */
  subscriptionsOfAccount(accountId: number): Promise<AlertSubscription[]> {
    return this.request(`/alerts/subscriptions?accountId=${accountId}`, {
      bot: true,
    });
  }

  /** (accountId, runDate) 알림을 이미 보낸 채널 ID들 */
  async sentChannels(accountId: number, runDate: string): Promise<string[]> {
    const result = await this.request<{ channelIds: string[] }>(
      `/alerts/deliveries?accountId=${accountId}&runDate=${runDate}`,
      { bot: true },
    );
    return result.channelIds;
  }

  /** 채널로 보낸 알림을 기록한다. 같은 기록을 다시 보내도 된다 */
  async recordDelivery(
    channelId: string,
    accountId: number,
    runDate: string,
  ): Promise<void> {
    await this.request('/alerts/deliveries', {
      method: 'POST',
      body: { channelId, accountId: String(accountId), runDate },
      bot: true,
    });
  }

  private get<T>(path: string): Promise<T> {
    return this.request(path, {});
  }

  private async request<T>(path: string, options: RequestOptions): Promise<T> {
    const method = options.method ?? 'GET';
    const headers: Record<string, string> = { accept: 'application/json' };
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (options.bot) {
      if (!this.botApiKey) {
        throw new ApiError(`${method} ${path} 실패: BOT_API_KEY가 없습니다`);
      }
      headers['x-bot-key'] = this.botApiKey;
    }

    let response: Response;
    try {
      response = await this.fetchFn(this.baseUrl + path, {
        method,
        headers,
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.name : String(err);
      throw new ApiError(`${method} ${path} 실패: ${reason}`);
    }

    if (!response.ok) {
      throw new ApiError(
        `${method} ${path} 응답 ${response.status}`,
        response.status,
      );
    }

    const text = await response.text();
    if (!text) {
      return {} as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(
        `${method} ${path} 응답이 JSON이 아닙니다`,
        response.status,
      );
    }
  }
}
