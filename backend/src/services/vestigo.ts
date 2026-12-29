import axios from 'axios';

import { RealtimeError } from '../realtime/access';
import { upstreamAgent } from './tls';
import { UpstreamConnection } from './upstream';

export const VESTIGO_DEFAULT_PORT = '7720';

/** What a Vestigo widget shows. */
export type VestigoStats = {
    weekHours: number;
    lifetimeHours: number;
    games: number;
    streakDays: number;
    lastPlayed: string | null;
};

const TIMEOUT_MS = 10_000;

export const readVestigoStats = async (connection: UpstreamConnection, signal: AbortSignal): Promise<VestigoStats> => {
    // A server without a password needs no token
    const { data } = await axios.get(`${connection.origin}/api/v1/widget`, {
        headers: connection.apiToken ? { Authorization: `Bearer ${connection.apiToken}` } : {},
        timeout: TIMEOUT_MS,
        httpsAgent: upstreamAgent,
        signal
    });

    if (typeof data?.lifetime_hours !== 'number' || typeof data?.games !== 'number') {
        throw new RealtimeError('UNAVAILABLE', 'This address did not answer like a Vestigo server');
    }

    return {
        weekHours: data.week_hours ?? 0,
        lifetimeHours: data.lifetime_hours,
        games: data.games,
        streakDays: data.streak_days ?? 0,
        lastPlayed: data.last_played ?? null
    };
};
