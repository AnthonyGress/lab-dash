import axios from 'axios';

import { RealtimeError } from '../realtime/access';
import { upstreamAgent } from './tls';
import { UpstreamConnection } from './upstream';

const TIMEOUT_MS = 10_000;
// Library sizes and titles change rarely and are costly to look up
const LIBRARY_TTL_MS = 15 * 60 * 1000;
const TITLE_TTL_MS = 6 * 60 * 60 * 1000;
const SHOWN_REQUESTS = 8;

type Cached<T> = { expires: number; value: T };

const remember = async <T>(cache: Map<string, Cached<T>>, key: string, ttlMs: number, load: () => Promise<T>): Promise<T> => {
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;

    const value = await load();
    cache.set(key, { expires: Date.now() + ttlMs, value });
    return value;
};

const requireApiKey = (connection: UpstreamConnection): string => {
    if (!connection.apiKey) {
        throw new RealtimeError('BAD_REQUEST', 'API key is required or could not be decrypted');
    }
    return connection.apiKey;
};

export type MediaServerSnapshot = {
    /** Sessions that are playing something, reduced to what the widget shows */
    sessions: Array<Record<string, unknown>>;
    libraryStats: { tvShows: number; movies: number };
};

const libraryCache = new Map<string, Cached<MediaServerSnapshot['libraryStats']>>();

// ---------------------------------------------------------------- Jellyfin / Emby

export const MEDIA_SERVER_WIDGET_TYPE = 'media-server-widget';
export const JELLYFIN_DEFAULT_PORT = '8096';

const jellyfinRequest = async (
    connection: UpstreamConnection,
    method: 'get' | 'post',
    path: string,
    options: { data?: unknown; signal?: AbortSignal } = {}
): Promise<any> => {
    const apiKey = requireApiKey(connection);

    return (await axios.request({
        url: `${connection.origin}${path}`,
        method,
        headers: {
            Authorization: `MediaBrowser Token="${apiKey}"`,
            'X-MediaBrowser-Token': apiKey,
            Accept: 'application/json',
            'User-Agent': 'Lab-Dash/1.0'
        },
        timeout: TIMEOUT_MS,
        httpsAgent: upstreamAgent,
        ...options
    })).data;
};

const jellyfin = (connection: UpstreamConnection, path: string, signal?: AbortSignal) => (
    jellyfinRequest(connection, 'get', path, { signal })
);

const countItems = async (connection: UpstreamConnection, type: string, signal: AbortSignal): Promise<number> => {
    // Limit=0 returns the total without transferring the library itself
    const result = await jellyfin(connection, `/Items?IncludeItemTypes=${type}&Recursive=true&Limit=0`, signal);
    return result?.TotalRecordCount ?? result?.Items?.length ?? 0;
};

export const readJellyfinServer = async (connection: UpstreamConnection, signal: AbortSignal): Promise<MediaServerSnapshot> => {
    const all: any[] = await jellyfin(connection, '/Sessions', signal) || [];

    const sessions = all.filter(session => session.NowPlayingItem).map(session => ({
        Id: session.Id,
        UserName: session.UserName,
        Client: session.Client,
        DeviceName: session.DeviceName,
        PlayState: session.PlayState && {
            IsPaused: session.PlayState.IsPaused,
            PositionTicks: session.PlayState.PositionTicks,
            PlayMethod: session.PlayState.PlayMethod
        },
        NowPlayingItem: {
            Id: session.NowPlayingItem.Id,
            Name: session.NowPlayingItem.Name,
            Type: session.NowPlayingItem.Type,
            RunTimeTicks: session.NowPlayingItem.RunTimeTicks,
            ProductionYear: session.NowPlayingItem.ProductionYear,
            SeriesName: session.NowPlayingItem.SeriesName,
            SeasonName: session.NowPlayingItem.SeasonName,
            IndexNumber: session.NowPlayingItem.IndexNumber,
            ParentIndexNumber: session.NowPlayingItem.ParentIndexNumber,
            ImageTags: { Primary: session.NowPlayingItem.ImageTags?.Primary }
        }
    }));

    // Library sizes are a nicety: what is playing is still worth showing without them
    const libraryStats = await remember(libraryCache, `${connection.origin}|${connection.apiKey}`, LIBRARY_TTL_MS, async () => {
        const [tvShows, movies] = await Promise.all([
            countItems(connection, 'Series', signal),
            countItems(connection, 'Movie', signal)
        ]);
        return { tvShows, movies };
    }).catch(() => ({ tvShows: 0, movies: 0 }));

    return { sessions, libraryStats };
};

// Jellyfin and Emby have no "disable for a while": Lab Dash switches the account
// off and on again itself, see services/media-access.ts

/** Who is behind a session, and everything else they are playing right now. */
export const findJellyfinSessionUser = async (
    connection: UpstreamConnection,
    sessionId: string
): Promise<{ userId: string; userName: string; sessionIds: string[] }> => {
    const all: Array<{ Id: string; UserId?: string; UserName?: string }> = await jellyfin(connection, '/Sessions') || [];
    const session = all.find(candidate => candidate.Id === sessionId);
    if (!session?.UserId) {
        throw new RealtimeError('NOT_FOUND', 'That session has ended');
    }

    return {
        userId: session.UserId,
        userName: session.UserName || 'This user',
        sessionIds: all.filter(candidate => candidate.UserId === session.UserId).map(candidate => candidate.Id)
    };
};

/** What a user may do on the server, including whether the account is an administrator or disabled. */
export const readJellyfinUserPolicy = async (
    connection: UpstreamConnection,
    userId: string
): Promise<Record<string, unknown>> => {
    const user = await jellyfinRequest(connection, 'get', `/Users/${encodeURIComponent(userId)}`);
    if (!user?.Policy || typeof user.Policy !== 'object') {
        throw new RealtimeError('UNAVAILABLE', 'The server did not return the settings of that user');
    }
    return user.Policy;
};

/**
 * Switches an account off or on. A disabled user is signed out of every device
 * and cannot sign in. The server only accepts the policy as a whole, so the
 * current one is sent back with the one flag changed.
 */
export const setJellyfinUserDisabled = async (
    connection: UpstreamConnection,
    userId: string,
    disabled: boolean,
    policy?: Record<string, unknown>
): Promise<void> => {
    const current = policy ?? await readJellyfinUserPolicy(connection, userId);

    await jellyfinRequest(connection, 'post', `/Users/${encodeURIComponent(userId)}/Policy`, {
        data: { ...current, IsDisabled: disabled }
    });
};

/** Asks the client to stop playing. Clients are free to ignore it. */
export const stopJellyfinSession = async (connection: UpstreamConnection, sessionId: string): Promise<void> => {
    await jellyfinRequest(connection, 'post', `/Sessions/${encodeURIComponent(sessionId)}/Playing/Stop`);
};

// ---------------------------------------------------------------- Plex

// The widget reads Jellyfin's session shape, so Plex's is translated into it
const PLEX_ITEM_TYPES = new Map([['episode', 'Episode'], ['movie', 'Movie'], ['track', 'Audio'], ['clip', 'Video']]);
// Plex counts time in milliseconds, Jellyfin in ticks of 100 nanoseconds
const TICKS_PER_MS = 10_000;
const POSTER_SIZE = 80;
const POSTER_MAX_BYTES = 200_000;
const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Artwork of what is playing right now, per server: thumb path to data URI */
const posterCache = new Map<string, Map<string, string>>();

const plexRequest = (connection: UpstreamConnection, signal: AbortSignal) => ({
    headers: { 'X-Plex-Token': requireApiKey(connection), 'User-Agent': 'Lab-Dash/1.0' },
    timeout: TIMEOUT_MS,
    httpsAgent: upstreamAgent,
    signal
});

const plex = async (connection: UpstreamConnection, path: string, signal: AbortSignal): Promise<any> => {
    const request = plexRequest(connection, signal);

    return (await axios.get(`${connection.origin}${path}`, {
        ...request,
        // Plex answers in XML unless asked otherwise
        headers: { ...request.headers, Accept: 'application/json' }
    })).data?.MediaContainer;
};

/**
 * Plex only hands out artwork to requests that carry the token, so the browser
 * cannot load it the way it loads Jellyfin's: the token would have to be sent to
 * everyone who can see the widget. A thumbnail is fetched here and passed on inline.
 */
const loadPlexPoster = async (connection: UpstreamConnection, thumb: string, signal: AbortSignal): Promise<string | undefined> => {
    const response = await axios.get(`${connection.origin}/photo/:/transcode`, {
        ...plexRequest(connection, signal),
        params: { width: POSTER_SIZE, height: POSTER_SIZE, minSize: 1, upscale: 1, url: thumb },
        responseType: 'arraybuffer',
        maxContentLength: POSTER_MAX_BYTES
    });

    const type = String(response.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    return POSTER_TYPES.includes(type) ? `data:${type};base64,${Buffer.from(response.data).toString('base64')}` : undefined;
};

const plexThumb = (item: any): string | undefined => (
    [item.thumb, item.parentThumb, item.grandparentThumb].find(thumb => typeof thumb === 'string' && thumb)
);

const plexPlayMethod = (transcode: any): string => {
    if (!transcode) return 'DirectPlay';
    return transcode.videoDecision === 'transcode' || transcode.audioDecision === 'transcode' ? 'Transcode' : 'DirectStream';
};

const countPlexItems = async (connection: UpstreamConnection, sections: any[], type: string, signal: AbortSignal): Promise<number> => {
    const totals = await Promise.all(sections.filter(section => section.type === type).map(async section => {
        // A page of size 0 returns the total without transferring the library itself
        const page = await plex(
            connection,
            `/library/sections/${encodeURIComponent(section.key)}/all?includeCollections=0&X-Plex-Container-Start=0&X-Plex-Container-Size=0`,
            signal
        );
        return Number(page?.totalSize ?? page?.size) || 0;
    }));

    return totals.reduce((sum, total) => sum + total, 0);
};

export const readPlexServer = async (connection: UpstreamConnection, signal: AbortSignal): Promise<MediaServerSnapshot> => {
    // Plex leaves the list out altogether when nothing is playing
    const playing: any[] = (await plex(connection, '/status/sessions', signal))?.Metadata || [];
    const cacheKey = `plex|${connection.origin}|${connection.apiKey}`;

    const known = posterCache.get(cacheKey);
    const posters = new Map<string, string>();
    await Promise.all([...new Set(playing.map(plexThumb))].map(async thumb => {
        if (!thumb) return;
        // Artwork is a nicety too: the session is listed with an icon when it cannot be had
        const poster = known?.get(thumb) ?? await loadPlexPoster(connection, thumb, signal).catch(() => undefined);
        if (poster) posters.set(thumb, poster);
    }));
    // Only what is playing is kept, so the cache does not grow with the library
    posterCache.set(cacheKey, posters);

    const sessions = playing.map(item => ({
        Id: String(item.sessionKey ?? item.Session?.id),
        UserName: item.User?.title,
        Client: item.Player?.product,
        DeviceName: item.Player?.title,
        PlayState: {
            IsPaused: item.Player?.state === 'paused',
            PositionTicks: (Number(item.viewOffset) || 0) * TICKS_PER_MS,
            PlayMethod: plexPlayMethod(item.TranscodeSession)
        },
        NowPlayingItem: {
            Id: item.ratingKey,
            Name: item.title,
            Type: PLEX_ITEM_TYPES.get(item.type) ?? item.type,
            RunTimeTicks: (Number(item.duration) || 0) * TICKS_PER_MS,
            ProductionYear: item.year,
            // On a music track these two name the artist and the album
            SeriesName: item.type === 'episode' ? item.grandparentTitle : undefined,
            SeasonName: item.type === 'episode' ? item.parentTitle : undefined,
            IndexNumber: item.index,
            ParentIndexNumber: item.parentIndex,
            ImageUrl: posters.get(plexThumb(item) ?? '')
        }
    }));

    const libraryStats = await remember(libraryCache, cacheKey, LIBRARY_TTL_MS, async () => {
        const sections: any[] = (await plex(connection, '/library/sections', signal))?.Directory || [];
        const [tvShows, movies] = await Promise.all([
            countPlexItems(connection, sections, 'show', signal),
            countPlexItems(connection, sections, 'movie', signal)
        ]);
        return { tvShows, movies };
    }).catch(() => ({ tvShows: 0, movies: 0 }));

    return { sessions, libraryStats };
};

// ---------------------------------------------------------------- Jellyseerr / Overseerr

const titleCache = new Map<string, Cached<Record<string, unknown>>>();

const seerr = async (
    connection: UpstreamConnection,
    method: 'get' | 'post',
    path: string,
    options: { params?: unknown; data?: unknown; signal?: AbortSignal } = {}
): Promise<any> => (await axios.request({
    url: `${connection.origin}/api/v1${path}`,
    method,
    headers: { 'X-Api-Key': requireApiKey(connection), 'Content-Type': 'application/json' },
    timeout: TIMEOUT_MS,
    httpsAgent: upstreamAgent,
    ...options
})).data;

/** The most recently touched requests, with titles, as the widget lists them. */
export const readMediaRequests = async (connection: UpstreamConnection, signal: AbortSignal) => {
    const list = await seerr(connection, 'get', '/request', { params: { take: 50, skip: 0, sort: 'added' }, signal });

    const recent: any[] = [...(list?.results || [])]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, SHOWN_REQUESTS);

    const requests = await Promise.all(recent.map(async request => {
        const media = request.media ?? {};
        const mediaType = media.mediaType === 'tv' ? 'tv' : 'movie';

        // The request itself carries no title; it is looked up once and kept
        const details = media.tmdbId
            ? await remember(titleCache, `${connection.origin}|${mediaType}|${media.tmdbId}`, TITLE_TTL_MS, async () => {
                const info = await seerr(connection, 'get', `/${mediaType}/${media.tmdbId}`, { signal });
                return {
                    title: info.title || info.name,
                    overview: info.overview,
                    releaseDate: info.releaseDate || info.firstAirDate,
                    posterPath: info.posterPath
                };
            }).catch(() => ({}))
            : {};

        return {
            id: request.id,
            type: request.type,
            status: request.status,
            createdAt: request.createdAt,
            updatedAt: request.updatedAt,
            profileName: request.profileName,
            seasons: (request.seasons || []).map((season: any) => ({
                id: season.id,
                seasonNumber: season.seasonNumber,
                status: season.status
            })),
            // Deliberately not the whole user record: it holds the e-mail address and permissions
            requestedBy: request.requestedBy && {
                id: request.requestedBy.id,
                displayName: request.requestedBy.displayName,
                avatar: request.requestedBy.avatar
            },
            media: {
                id: media.id,
                mediaType,
                tmdbId: media.tmdbId,
                status: media.status,
                status4k: media.status4k,
                ...details
            }
        };
    }));

    return { requests };
};

export const searchMedia = async (connection: UpstreamConnection, query: string) => {
    const data = await seerr(connection, 'get', `/search?query=${encodeURIComponent(query)}`);

    return {
        results: (data?.results || []).map((result: any) => ({
            id: result.id,
            mediaType: result.mediaType,
            title: result.title,
            name: result.name,
            overview: result.overview,
            releaseDate: result.releaseDate,
            firstAirDate: result.firstAirDate,
            posterPath: result.posterPath,
            status: result.status
        }))
    };
};

/** Seasons of a show and which of them are already requested or available. */
export const readTvDetails = async (connection: UpstreamConnection, tmdbId: number) => {
    const data = await seerr(connection, 'get', `/tv/${tmdbId}`);

    return {
        id: data.id,
        name: data.name,
        seasons: data.seasons || [],
        mediaInfo: data.mediaInfo && {
            status: data.mediaInfo.status,
            seasons: (data.mediaInfo.seasons || []).map((season: any) => ({
                seasonNumber: season.seasonNumber,
                status: season.status
            }))
        }
    };
};

export const createMediaRequest = async (
    connection: UpstreamConnection,
    mediaType: 'movie' | 'tv',
    mediaId: number,
    seasons?: number[]
): Promise<void> => {
    await seerr(connection, 'post', '/request', {
        data: { mediaType, mediaId, ...(mediaType === 'tv' && seasons?.length ? { seasons } : {}) }
    });
};

export const moderateMediaRequest = async (
    connection: UpstreamConnection,
    requestId: number,
    decision: 'approve' | 'decline'
): Promise<void> => {
    await seerr(connection, 'post', `/request/${requestId}/${decision}`, { data: {} });
};
