import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { getConfigFile } from './config-store';
import {
    findJellyfinSessionUser,
    JELLYFIN_DEFAULT_PORT,
    MEDIA_SERVER_WIDGET_TYPE,
    readJellyfinUserPolicy,
    setJellyfinUserDisabled,
    stopJellyfinSession
} from './media';
import { describeUpstreamError, readConnection, UpstreamConnection } from './upstream';
import { RealtimeError } from '../realtime/access';
import { findItemById } from '../utils/config-lookup';
import { decrypt, encrypt } from '../utils/crypto';

/**
 * Users of a Jellyfin or Emby server who are switched off for a while. Neither
 * server can time that itself, so the end time is kept here, on disk: access
 * has to come back after a restart too.
 */
export type DisabledUser = {
    id: string;
    /** The widget the user was disabled from */
    itemId: string;
    /** Jellyfin or Emby, for messages */
    serverName: string;
    origin: string;
    /**
     * Encrypted copy of the API key in use at the time. Without it nobody could
     * give access back once the widget is deleted or pointed at another server.
     */
    apiKey: string;
    userId: string;
    userName: string;
    /** When access comes back, in milliseconds since the epoch */
    until: number;
    /** Why giving access back failed the last time it was tried */
    lastError?: string;
};

const CHECK_INTERVAL_MS = 30_000;

// Next to the config file, but not inside it: importing a config or restoring
// a backup replaces that file as a whole and would forget who is disabled
const storeFile = (): string => path.join(path.dirname(getConfigFile()), 'media-disabled-users.json');

const load = (): DisabledUser[] => {
    try {
        const records = JSON.parse(fs.readFileSync(storeFile(), 'utf-8'));
        return Array.isArray(records) ? records : [];
    } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
            console.error('Could not read the list of disabled media server users:', (error as Error).message);
        }
        return [];
    }
};

/** Reads, changes and saves in one synchronous step, so two changes can never interleave. */
const update = (change: (records: DisabledUser[]) => DisabledUser[]): void => {
    const file = storeFile();
    const temporaryFile = `${file}.${process.pid}.tmp`;

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temporaryFile, JSON.stringify(change(load()), null, 2), 'utf-8');
    fs.renameSync(temporaryFile, file);
};

const forget = (id: string): void => update(records => records.filter(record => record.id !== id));

export const listDisabledUsers = (origin: string): DisabledUser[] => load().filter(record => record.origin === origin);

/**
 * Switches off the account behind a session until `seconds` from now.
 * Administrators are left alone, and so is anyone who is already disabled:
 * that was done on the server itself, and is not ours to undo later.
 */
export const disableUser = async (
    target: { itemId: string; serverName: string; connection: UpstreamConnection },
    sessionId: string,
    seconds: number
): Promise<void> => {
    const { itemId, serverName, connection } = target;
    const { userId, userName, sessionIds } = await findJellyfinSessionUser(connection, sessionId);
    const policy = await readJellyfinUserPolicy(connection, userId);

    if (policy.IsAdministrator) {
        throw new RealtimeError('BAD_REQUEST', 'Administrators cannot be disabled');
    }
    const known = load().find(record => record.origin === connection.origin && record.userId === userId);
    if (policy.IsDisabled && !known) {
        throw new RealtimeError('BAD_REQUEST', `${userName} is already disabled on ${serverName}`);
    }

    // Written down before the account is touched: if the app stops in between,
    // a note about an enabled user does no harm, a disabled user without a note would stay locked out
    const record: DisabledUser = {
        id: known?.id ?? crypto.randomUUID(),
        itemId,
        serverName,
        origin: connection.origin,
        apiKey: encrypt(connection.apiKey ?? ''),
        userId,
        userName,
        until: Date.now() + seconds * 1000
    };
    update(records => [...records.filter(other => other.id !== record.id), record]);

    // The server drops the sessions of a disabled user, after which a player can no longer be told to stop
    await Promise.allSettled(sessionIds.map(id => stopJellyfinSession(connection, id)));

    try {
        await setJellyfinUserDisabled(connection, userId, true, policy);
    } catch (error) {
        update(records => [...records.filter(other => other.id !== record.id), ...(known ? [known] : [])]);
        throw error;
    }
};

/** Switches the account back on and forgets it. */
const restore = async (record: DisabledUser, connection: UpstreamConnection): Promise<void> => {
    try {
        await setJellyfinUserDisabled(connection, record.userId, false);
    } catch (error) {
        // A user who was deleted on the server in the meantime has nothing left to restore
        if ((error as { response?: { status?: number } })?.response?.status !== 404) throw error;
    }
    forget(record.id);
};

/** Gives access back now, however much time is left. `connection` is that of the widget asking. */
export const enableUser = async (connection: UpstreamConnection, id: string): Promise<void> => {
    const record = load().find(candidate => candidate.id === id && candidate.origin === connection.origin);
    if (!record) {
        throw new RealtimeError('NOT_FOUND', 'That user is no longer disabled');
    }
    await restore(record, connection);
};

/** The widget's own credentials while it still points at the server, otherwise the copy taken at the time. */
const connectionFor = (record: DisabledUser): UpstreamConnection => {
    const item = findItemById(record.itemId);
    if (item?.type === MEDIA_SERVER_WIDGET_TYPE && item.config?.clientType !== 'plex') {
        try {
            const connection = readConnection(item, JELLYFIN_DEFAULT_PORT);
            // A key that was changed in the widget since is the one that works now
            if (connection.origin === record.origin && connection.apiKey) return connection;
        } catch {
            // Credentials that no longer decrypt: the copy below is all there is
        }
    }

    return { origin: record.origin, apiKey: decrypt(record.apiKey) || undefined };
};

let restoring = false;

/**
 * Gives access back to everyone whose time is up. A server that cannot be
 * reached keeps its users on the list, and they are tried again next time.
 */
export const restoreExpired = async (now = Date.now()): Promise<void> => {
    if (restoring) return;
    restoring = true;

    try {
        for (const record of load().filter(candidate => candidate.until <= now)) {
            try {
                await restore(record, connectionFor(record));
            } catch (error) {
                const { message } = describeUpstreamError(record.serverName, error);
                // Said once, not every half minute for as long as the server is away
                if (message !== record.lastError) {
                    console.error(`Could not give ${record.userName} access to ${record.serverName} back (${message}). Trying again every ${CHECK_INTERVAL_MS / 1000} seconds.`);
                    update(records => records.map(other => (other.id === record.id ? { ...other, lastError: message } : other)));
                }
            }
        }
    } finally {
        restoring = false;
    }
};

/** Starts the clock. Whatever ran out while the app was not running is restored right away. */
export const startMediaAccessTimer = (): ReturnType<typeof setInterval> => {
    const check = (): void => {
        restoreExpired().catch(error => console.error('Could not check for media server users to enable:', error));
    };

    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    // Nothing to wait for when the server is shutting down
    timer.unref();
    return timer;
};
