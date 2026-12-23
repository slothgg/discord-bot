/** GET /users/:name */
export interface User {
  id: number;
  username: string;
  userWarId: number;
  clanWarId: number | null;
}

/** GET /clans/:id */
export interface Clan {
  clanId: number;
  clanTag: string;
  clanName: string;
  description: string | null;
  emblemUrl: string | null;
}

/** GET /stats?userWargamingId= */
export interface Stats {
  rating?: {
    wn8: string;
    winRate: string;
    battleCount: number;
  };
  compareWN8?: string;
  compareWinRate?: string;
  compareBattleCount?: string;
}

export interface RecentStats {
  battles: number;
  wn8: number | null;
  winRate: number | null;
}

/** GET /stats/recent?userWargamingId= */
export interface RecentStatsResponse {
  rating?: {
    recent24hr?: RecentStats | null;
    recent1000battles?: RecentStats | null;
  };
}

/** POST /alerts/subscriptions 요청 */
export interface NewAlertSubscription {
  guildId: string;
  channelId: string;
  accountId: string;
  nickname: string;
  createdBy: string;
}

/** GET /alerts/subscriptions */
export interface AlertSubscription {
  guildId: string;
  channelId: string;
  accountId: number;
  nickname: string;
  createdAt: string;
}

/** POST /alerts/subscriptions 응답 */
export interface SubscribeResult {
  created: boolean;
  subscription: AlertSubscription;
}
