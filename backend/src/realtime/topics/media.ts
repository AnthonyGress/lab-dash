import {
    createMediaRequest,
    JELLYFIN_DEFAULT_PORT,
    MEDIA_SERVER_WIDGET_TYPE,
    MediaServerSnapshot,
    moderateMediaRequest,
    readJellyfinServer,
    readMediaRequests,
    readPlexServer,
    readTvDetails,
    searchMedia
} from '../../services/media';
import { disableUser, enableUser, listDisabledUsers } from '../../services/media-access';
import { describeUpstreamError, readConnection, sourceId, UpstreamConnection } from '../../services/upstream';
import { Principal, RealtimeError, resolveItem } from '../access';
import { MethodContext, Registry } from '../registry';

const MEDIA_SERVER_TYPES = [MEDIA_SERVER_WIDGET_TYPE];
const REQUEST_MANAGER_TYPES = ['media-request-manager-widget'];

// A user can be disabled for a minute up to a week
const MIN_DISABLE_SECONDS = 60;
const MAX_DISABLE_SECONDS = 7 * 24 * 60 * 60;
// The list of disabled users only changes by itself when someone's time runs out
const DISABLED_INTERVAL_MS = 30_000;
const NOBODY_DISABLED_INTERVAL_MS = 5 * 60 * 1000;

type Target = { name: string; connection: UpstreamConnection; key: string };

type MediaServer = {
    name: string;
    defaultPort: string;
    read: (connection: UpstreamConnection, signal: AbortSignal) => Promise<MediaServerSnapshot>;
    /** Whether an account can be switched off and on again through the server's API */
    canDisableUsers: boolean;
};

const MEDIA_SERVERS = new Map<string, MediaServer>([
    // Jellyfin and Emby use the same API
    ['jellyfin', { name: 'Jellyfin', defaultPort: JELLYFIN_DEFAULT_PORT, read: readJellyfinServer, canDisableUsers: true }],
    ['emby', { name: 'Emby', defaultPort: JELLYFIN_DEFAULT_PORT, read: readJellyfinServer, canDisableUsers: true }],
    // Plex keeps its accounts at plex.tv: the server itself cannot lock one out
    ['plex', { name: 'Plex', defaultPort: '32400', read: readPlexServer, canDisableUsers: false }]
]);

const resolveMediaServer = (
    principal: Principal,
    itemId: string | undefined,
    mode: 'read' | 'write' = 'read'
): Target & Pick<MediaServer, 'read' | 'canDisableUsers'> => {
    const item = resolveItem(principal, itemId, MEDIA_SERVER_TYPES, mode);
    const clientType = String(item.config?.clientType || 'jellyfin');
    const server = MEDIA_SERVERS.get(clientType);
    if (!server) {
        throw new RealtimeError('BAD_REQUEST', `${clientType} is not yet supported`);
    }

    const connection = readConnection(item, server.defaultPort);
    // The same address read as Plex and as Jellyfin must not end up sharing one poller
    const key = `media.sessions:${sourceId(server.read === readPlexServer, connection)}`;

    return { name: server.name, connection, key, read: server.read, canDisableUsers: server.canDisableUsers };
};

/**
 * A server whose users can be disabled, for administrators only. That goes for
 * the list of who is disabled too: a guest looking at a public widget is not
 * told who has been locked out.
 */
const resolveUserAccess = (principal: Principal, itemId: string | undefined): Target & { disabledKey: string } => {
    const { name, connection, key, canDisableUsers } = resolveMediaServer(principal, itemId, 'write');
    if (!canDisableUsers) {
        throw new RealtimeError('BAD_REQUEST', `Disabling users is not supported for ${name}`);
    }

    // Two widgets on one server show the same list, whichever key each of them uses
    return { name, connection, key, disabledKey: `media.disabled:${sourceId(connection.origin)}` };
};

/** Wraps a change to who may use a media server, and pushes the result to everyone watching. */
const userAccessMethod = (run: (target: Target, params: Record<string, unknown>, itemId: string) => Promise<void>) => (
    async ({ principal, itemId, params, hub }: MethodContext) => {
        const target = resolveUserAccess(principal, itemId);

        try {
            await run(target, (params && typeof params === 'object' ? params : {}) as Record<string, unknown>, itemId as string);
        } catch (error) {
            throw describeUpstreamError(target.name, error);
        }

        hub.refresh(target.key);
        hub.refresh(target.disabledKey);
        return { success: true };
    }
);

const resolveRequestManager = (principal: Principal, itemId: string | undefined, mode: 'read' | 'write'): Target => {
    const item = resolveItem(principal, itemId, REQUEST_MANAGER_TYPES, mode);
    const connection = readConnection(item, '5055');
    const name = item.config?.service === 'overseerr' ? 'Overseerr' : 'Jellyseerr';

    return { name, connection, key: `media.requests:${sourceId(connection)}` };
};

const readNumber = (value: unknown, field: string): number => {
    const number = Number(value);
    if (value === undefined || value === null || value === '' || !Number.isInteger(number) || number < 1) {
        throw new RealtimeError('BAD_REQUEST', `${field} is required`);
    }
    return number;
};

/** Wraps a request-manager call: resolves the item, runs it, and words failures for the user. */
const requestManagerMethod = <T>(
    mode: 'read' | 'write',
    run: (target: Target, params: Record<string, unknown>, context: MethodContext) => Promise<T>
) => async (context: MethodContext): Promise<T> => {
    const target = resolveRequestManager(context.principal, context.itemId, mode);
    const params = (context.params && typeof context.params === 'object' ? context.params : {}) as Record<string, unknown>;

    try {
        return await run(target, params, context);
    } catch (error) {
        throw describeUpstreamError(target.name, error);
    }
};

export const registerMediaTopics = (registry: Registry): void => {
    // What is playing on a Jellyfin, Emby or Plex server, and how large its libraries are
    registry.topic('media.sessions', (principal, itemId) => {
        const { name, connection, key, read } = resolveMediaServer(principal, itemId);

        return {
            key,
            // Playback position is only interesting while someone is watching
            intervalMs: data => ((data as MediaServerSnapshot | undefined)?.sessions.length ? 15_000 : 60_000),
            read: async signal => {
                try {
                    return await read(connection, signal);
                } catch (error) {
                    throw describeUpstreamError(name, error);
                }
            }
        };
    });

    // Who is disabled on a Jellyfin or Emby server for now, and for how much longer
    registry.topic('media.disabled', (principal, itemId) => {
        const { connection, disabledKey } = resolveUserAccess(principal, itemId);

        return {
            key: disabledKey,
            intervalMs: data => (
                (data as { users: unknown[] } | undefined)?.users.length ? DISABLED_INTERVAL_MS : NOBODY_DISABLED_INTERVAL_MS
            ),
            // Kept by Lab Dash itself, so there is no server to ask
            read: async () => ({
                users: listDisabledUsers(connection.origin).map(({ id, userName, until, lastError }) => ({
                    id,
                    userName,
                    // Seconds left rather than a time of day: the browser's clock may be off
                    remainingSeconds: Math.max(0, Math.ceil((until - Date.now()) / 1000)),
                    error: lastError
                }))
            })
        };
    });

    registry
        // Signs a user out of every device and keeps them out until the time is up
        .method('media.disableUser', userAccessMethod(async ({ name, connection }, { sessionId, seconds }, itemId) => {
            if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) {
                throw new RealtimeError('BAD_REQUEST', 'sessionId is required');
            }
            if (!Number.isInteger(seconds) || (seconds as number) < MIN_DISABLE_SECONDS || (seconds as number) > MAX_DISABLE_SECONDS) {
                throw new RealtimeError('BAD_REQUEST', 'seconds must be a whole number between a minute and a week');
            }

            await disableUser({ itemId, serverName: name, connection }, sessionId, seconds as number);
        }))
        // Gives access back early, at any moment
        .method('media.enableUser', userAccessMethod(async ({ connection }, { id }) => {
            if (typeof id !== 'string' || !id || id.length > 200) {
                throw new RealtimeError('BAD_REQUEST', 'id is required');
            }

            await enableUser(connection, id);
        }));

    // The latest media requests of a Jellyseerr or Overseerr instance
    registry.topic('media.requests', (principal, itemId) => {
        const { name, connection, key } = resolveRequestManager(principal, itemId, 'read');

        return {
            key,
            intervalMs: 20_000,
            read: async signal => {
                try {
                    return await readMediaRequests(connection, signal);
                } catch (error) {
                    throw describeUpstreamError(name, error);
                }
            }
        };
    });

    registry
        .method('media.search', requestManagerMethod('read', ({ connection }, { query }) => {
            if (typeof query !== 'string' || !query.trim() || query.length > 200) {
                throw new RealtimeError('BAD_REQUEST', 'Search query is required');
            }
            return searchMedia(connection, query.trim());
        }))
        .method('media.tvDetails', requestManagerMethod('read', ({ connection }, { tmdbId }) => (
            readTvDetails(connection, readNumber(tmdbId, 'tmdbId'))
        )))
        // Requesting, approving and declining act on the owner's Jellyseerr account: admins only
        .method('media.request', requestManagerMethod('write', async ({ connection, key }, { mediaType, mediaId, seasons }, { hub }) => {
            if (mediaType !== 'movie' && mediaType !== 'tv') {
                throw new RealtimeError('BAD_REQUEST', 'mediaType and mediaId are required');
            }
            const seasonNumbers = Array.isArray(seasons) ? seasons.filter(Number.isInteger).slice(0, 200) as number[] : undefined;

            await createMediaRequest(connection, mediaType, readNumber(mediaId, 'mediaId'), seasonNumbers);
            hub.refresh(key);
            return { success: true };
        }))
        .method('media.approve', requestManagerMethod('write', async ({ connection, key }, { requestId }, { hub }) => {
            await moderateMediaRequest(connection, readNumber(requestId, 'requestId'), 'approve');
            hub.refresh(key);
            return { success: true };
        }))
        .method('media.decline', requestManagerMethod('write', async ({ connection, key }, { requestId }, { hub }) => {
            await moderateMediaRequest(connection, readNumber(requestId, 'requestId'), 'decline');
            hub.refresh(key);
            return { success: true };
        }));
};
