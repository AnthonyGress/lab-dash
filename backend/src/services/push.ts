import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { getConfigFile } from './config-store';
import { Audience, monitor, Transition, UptimeMonitor } from './monitor';
import { readUsers } from './users';
import { decrypt, encrypt } from '../utils/crypto';

/** A browser or installed app that asked to be notified, as `PushSubscription.toJSON()` describes it. */
export type DeviceSubscription = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
};

type StoredSubscription = DeviceSubscription & {
    username: string;
    createdAt: number;
    /** Host name the device had the dashboard open on when it subscribed */
    host?: string;
};

type VapidKeys = { publicKey: string; privateKey: string };

type Store = {
    /** Identifies this server to the push services. The private key is stored encrypted. */
    vapid?: VapidKeys;
    subscriptions: StoredSubscription[];
};

/** What the service worker receives. It writes the time of `since` in the device's own format. */
export type PushMessage = {
    title: string;
    body?: string;
    since?: number;
    /** A newer notification with the same tag replaces the older one on the device */
    tag: string;
    url: string;
};

export type PushOptions = {
    TTL: number;
    urgency: 'high';
    topic?: string;
    timeout: number;
    vapidDetails: VapidKeys & { subject: string };
};

export type PushSender = (subscription: DeviceSubscription, payload: string, options: PushOptions) => Promise<unknown>;

/** Bad input from the client, with a message that is safe to show. */
export class PushInputError extends Error {}

// The server sends a request to the endpoint a client hands in, so only the
// push services of the browser vendors are accepted
const PUSH_HOSTS = [
    'fcm.googleapis.com',
    'android.googleapis.com',
    'push.services.mozilla.com',
    'push.apple.com',
    'notify.windows.com'
];

const MAX_DEVICES_PER_ACCOUNT = 20;
// A push service keeps a notification this long for a device that is switched off
const TTL_SECONDS = 60 * 60;
const SEND_TIMEOUT_MS = 10_000;
// Services that fail together (a switch, the internet connection) are reported in one notification
const BATCH_DELAY_MS = 5000;
const NAMES_IN_SUMMARY = 6;
const BASE64_URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** A host name as a URL holds it, or undefined for anything that is more, or less, than a host name. */
const hostnameOf = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value || value.length > 253) return undefined;
    try {
        const { hostname } = new URL(`https://${value}`);
        return hostname === value.toLowerCase() ? hostname : undefined;
    } catch {
        return undefined;
    }
};

const isLoopback = (hostname: string): boolean => (
    hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.startsWith('127.') || hostname === '[::1]'
);

/**
 * Who a push service can turn to about this server. Unless VAPID_SUBJECT names
 * someone, that is the address the device has the dashboard open on. Apple
 * refuses "localhost", so a dashboard opened on the machine it runs on goes by
 * the name of that machine.
 */
const subjectFor = (host: string | undefined): string => {
    const configured = process.env.VAPID_SUBJECT?.trim();
    if (configured) return configured;

    const hostname = [host, os.hostname()]
        .map(hostnameOf)
        .find(candidate => candidate !== undefined && !isLoopback(candidate));
    // Well-formed, and says nothing: a machine without a name of its own has nothing better to offer
    return `https://${hostname ?? 'lab-dash.invalid'}`;
};

const allowedHosts = (): string[] => [
    ...PUSH_HOSTS,
    ...(process.env.PUSH_ALLOWED_HOSTS ?? '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean)
];

// Next to the config file, but not inside it: a config import or a restored
// backup must not sign every device out of its notifications
const storeFile = (): string => path.join(path.dirname(getConfigFile()), 'push.json');

const load = (): Store => {
    try {
        const store = JSON.parse(fs.readFileSync(storeFile(), 'utf-8'));
        return {
            vapid: store?.vapid,
            subscriptions: Array.isArray(store?.subscriptions) ? store.subscriptions : []
        };
    } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') {
            console.error('Could not read the notification subscriptions:', (error as Error).message);
        }
        return { subscriptions: [] };
    }
};

/** Reads, changes and saves in one synchronous step, so two changes can never interleave. */
const update = (change: (store: Store) => Store): Store => {
    const file = storeFile();
    const temporaryFile = `${file}.${process.pid}.tmp`;
    const next = change(load());

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temporaryFile, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(temporaryFile, file);
    return next;
};

let sender: PushSender | undefined;

/** Replaces the call to the push services, so tests can see what would be sent. */
export const setPushSender = (replacement: PushSender | undefined): void => {
    sender = replacement;
};

const vapidKeys = async (): Promise<VapidKeys> => {
    // Loaded on first use: the server starts and runs without it when nobody uses notifications
    const { generateVAPIDKeys } = await import('web-push');

    // From here to the save nothing waits, so two requests cannot each create a pair
    const saved = load().vapid;
    const privateKey = saved?.privateKey ? decrypt(saved.privateKey) : '';
    if (saved?.publicKey && privateKey) return { publicKey: saved.publicKey, privateKey };

    const fresh = generateVAPIDKeys();
    update(store => ({
        vapid: { publicKey: fresh.publicKey, privateKey: encrypt(fresh.privateKey) },
        // Devices subscribed to a pair that can no longer be read (SECRET changed) cannot be reached with a new one
        subscriptions: saved ? [] : store.subscriptions
    }));
    return fresh;
};

/** The key a browser needs to subscribe to this server. */
export const getPublicKey = async (): Promise<string> => (await vapidKeys()).publicKey;

const readSubscription = (input: unknown): DeviceSubscription => {
    const { endpoint, keys } = (input ?? {}) as Partial<DeviceSubscription>;

    if (typeof endpoint !== 'string' || endpoint.length > 2048) {
        throw new PushInputError('Invalid subscription');
    }

    let url: URL;
    try {
        url = new URL(endpoint);
    } catch {
        throw new PushInputError('Invalid subscription');
    }

    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || !allowedHosts().some(allowed => host === allowed || host.endsWith(`.${allowed}`))) {
        throw new PushInputError('This browser\'s push service is not supported');
    }

    const { p256dh, auth } = keys ?? {} as DeviceSubscription['keys'];
    const isKey = (value: unknown, maxLength: number): value is string => (
        typeof value === 'string' && value.length <= maxLength && BASE64_URL.test(value)
    );
    if (!isKey(p256dh, 200) || !isKey(auth, 100)) {
        throw new PushInputError('Invalid subscription');
    }

    return { endpoint, keys: { p256dh, auth } };
};

/**
 * Remembers a device for an account. Subscribing again from the same device replaces the earlier entry.
 * @param host the host name the device has the dashboard open on
 */
export const saveSubscription = (username: string, input: unknown, host?: string): void => {
    const subscription = readSubscription(input);
    const hostname = hostnameOf(host);

    update(store => {
        const others = store.subscriptions.filter(saved => saved.endpoint !== subscription.endpoint);
        const mine = others.filter(saved => saved.username === username);
        // The oldest devices of an account make room for new ones
        const dropped = new Set(mine.slice(0, Math.max(0, mine.length - MAX_DEVICES_PER_ACCOUNT + 1)));

        return {
            ...store,
            subscriptions: [
                ...others.filter(saved => !dropped.has(saved)),
                { ...subscription, username, createdAt: Date.now(), ...(hostname ? { host: hostname } : {}) }
            ]
        };
    });
};

/** Forgets a device. Only the account that subscribed it can do so. */
export const removeSubscription = (username: string, endpoint: unknown): void => {
    if (typeof endpoint !== 'string' || !endpoint) throw new PushInputError('Invalid subscription');

    update(store => ({
        ...store,
        subscriptions: store.subscriptions.filter(saved => saved.endpoint !== endpoint || saved.username !== username)
    }));
};

export const listSubscriptions = (): StoredSubscription[] => load().subscriptions;

const send: PushSender = async (subscription, payload, options) => {
    const { sendNotification } = await import('web-push');
    return sendNotification(subscription, payload, options);
};

/** Sends one message to several devices. @returns how many of them the push services refused */
const deliver = async (subscriptions: StoredSubscription[], message: PushMessage, topic?: string): Promise<number> => {
    if (subscriptions.length === 0) return 0;

    const keys = await vapidKeys();
    const payload = JSON.stringify(message);
    const results = await Promise.allSettled(subscriptions.map(({ endpoint, keys: deviceKeys, host }) => (
        (sender ?? send)({ endpoint, keys: deviceKeys }, payload, {
            TTL: TTL_SECONDS,
            urgency: 'high',
            topic,
            timeout: SEND_TIMEOUT_MS,
            vapidDetails: { subject: subjectFor(host), ...keys }
        })
    )));

    const gone = new Set<string>();
    let failed = 0;
    results.forEach((result, index) => {
        if (result.status === 'fulfilled') return;
        failed += 1;

        const { statusCode, message: reason } = result.reason as { statusCode?: number; message?: string };
        // The browser was uninstalled, or the user took the permission back
        if (statusCode === 404 || statusCode === 410) {
            gone.add(subscriptions[index].endpoint);
            return;
        }
        console.error(`Push notification failed (${statusCode ?? 'no answer'}):`, reason);
    });

    if (gone.size > 0) {
        update(store => ({ ...store, subscriptions: store.subscriptions.filter(saved => !gone.has(saved.endpoint)) }));
    }
    return failed;
};

/** Sends a notification to one device of an account, to show that it arrives. */
export const sendTestNotification = async (username: string, endpoint: unknown): Promise<boolean> => {
    const subscription = load().subscriptions.find(saved => saved.endpoint === endpoint && saved.username === username);
    if (!subscription) throw new PushInputError('This device is not subscribed');

    const failed = await deliver([subscription], {
        title: 'Lab Dash notifications are working',
        body: 'This device is told when a service you follow goes down or comes back.',
        tag: 'test',
        url: '/'
    });
    return failed === 0;
};

const duration = (ms: number): string => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const units: Array<[string, number]> = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];
    const first = units.findIndex(([, size]) => seconds >= size);
    if (first === -1) return '0s';

    // Two units are plenty: "2h 5m", not "2h 5m 12s"
    const parts: string[] = [];
    let rest = seconds;
    for (const [name, size] of units.slice(first, first + 2)) {
        const amount = Math.floor(rest / size);
        rest -= amount * size;
        if (amount > 0) parts.push(`${amount}${name}`);
    }
    return parts.join(' ');
};

const names = (labels: string[]): string => (
    labels.length <= NAMES_IN_SUMMARY
        ? labels.join(', ')
        : `${labels.slice(0, NAMES_IN_SUMMARY).join(', ')} and ${labels.length - NAMES_IN_SUMMARY} more`
);

const tagOf = (key: string): string => crypto.createHash('sha256').update(key).digest('base64url').slice(0, 32);

type Change = { transition: Transition; label: string };

const describe = (changes: Change[]): { message: PushMessage; topic?: string } => {
    if (changes.length === 1) {
        const [{ transition, label }] = changes;
        const tag = tagOf(transition.key);

        return {
            message: transition.status === 'offline'
                ? { title: `${label} is down`, since: transition.startedAt, tag, url: '/' }
                : { title: `${label} is back up`, body: `Was down for ${duration(transition.at - transition.previousSince)}`, tag, url: '/' },
            // A push service still holding "down" for a sleeping device swaps it for "back up"
            topic: tag
        };
    }

    const down = changes.filter(change => change.transition.status === 'offline').map(change => change.label);
    const up = changes.filter(change => change.transition.status === 'online').map(change => change.label);
    const message: PushMessage = { title: `${changes.length} services changed status`, tag: 'summary', url: '/' };

    if (up.length === 0) {
        message.title = `${down.length} services are down`;
        message.body = names(down);
    } else if (down.length === 0) {
        message.title = `${up.length} services are back up`;
        message.body = names(up);
    } else {
        message.body = `Down: ${names(down)}. Back up: ${names(up)}`;
    }
    return { message };
};

/**
 * Tells subscribed devices about services that went down or came back. Only
 * services with notifications turned on are reported, and an account only hears
 * about services it can see on the dashboard.
 */
export const notifyTransitions = async (transitions: Transition[]): Promise<void> => {
    // A service that changed twice is reported as it stands now
    const latest = [...new Map(transitions.map(transition => [transition.key, transition])).values()];

    const roles = new Map(readUsers().map(user => [user.username, user.role]));
    const subscriptions = load().subscriptions;
    if (subscriptions.some(saved => !roles.has(saved.username))) {
        update(store => ({ ...store, subscriptions: store.subscriptions.filter(saved => roles.has(saved.username)) }));
    }

    const audiences: Audience[] = ['admin', 'public'];
    await Promise.all(audiences.map(async audience => {
        const devices = subscriptions.filter(saved => (
            roles.has(saved.username) && (roles.get(saved.username) === 'admin') === (audience === 'admin')
        ));
        if (devices.length === 0) return;

        const changes: Change[] = [];
        for (const transition of latest) {
            const item = transition.items.find(candidate => candidate.notify && (audience === 'admin' || candidate.isPublic));
            if (item) changes.push({ transition, label: item.label });
        }
        if (changes.length === 0) return;

        const { message, topic } = describe(changes);
        await deliver(devices, message, topic);
    }));
};

/**
 * Turns what the monitor finds into notifications.
 * @returns the function that stops doing so
 */
export const startPushNotifications = (source: UptimeMonitor = monitor, delayMs = BATCH_DELAY_MS): (() => void) => {
    let batch: Transition[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = (): void => {
        const transitions = batch;
        batch = [];
        timer = undefined;
        notifyTransitions(transitions).catch(error => {
            console.error('Could not send notifications:', (error as Error)?.message ?? error);
        });
    };

    const stop = source.onTransition(transition => {
        if (!transition.items.some(item => item.notify)) return;

        batch.push(transition);
        timer ??= setTimeout(flush, delayMs);
    });

    return () => {
        clearTimeout(timer);
        stop();
    };
};
