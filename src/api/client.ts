import type { Clan, RecentStatsResponse, Stats, User } from './types.ts';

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
}

export interface ApiClientOptions {
  baseUrl: string;
  /** 요청 하나의 제한 시간. /stats는 Wargaming API를 거치므로 넉넉히 둔다 */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: ApiClientOptions) {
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

  private async get<T>(path: string): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(this.baseUrl + path, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.name : String(err);
      throw new ApiError(`GET ${path} 실패: ${reason}`);
    }

    if (!response.ok) {
      throw new ApiError(
        `GET ${path} 응답 ${response.status}`,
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
      throw new ApiError(`GET ${path} 응답이 JSON이 아닙니다`, response.status);
    }
  }
}
