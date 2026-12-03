// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { Transition, UptimeMonitor } from '../../src/services/monitor';
import {
    DeviceSubscription,
    listSubscriptions,
    notifyTransitions,
    PushMessage,
    PushOptions,
    setPushSender,
    startPushNotifications
} from '../../src/services/push';
import { MonitoredItem } from '../../src/utils/config-lookup';
import { RunningApp, startApp } from '../helpers/http';
import { cookieFor } from '../helpers/sessions';

const ADMIN = cookieFor('admin');
const USER = cookieFor('user');
const STORE = path.join(path.dirname(process.env.CONFIG_FILE!), 'push.json');

const device = (name: string, host = 'fcm.googleapis.com'): DeviceSubscription => ({
    endpoint: `https://${host}/fcm/send/${name}`,
    keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' }
});

type Sent = { endpoint: string; message: PushMessage; options: PushOptions };
let sent: Sent[] = [];
/** Endpoints the push service answers with this status, as it does for a device that is gone */
let refused = new Map<string, number>();

let app: RunningApp;
const call: RunningApp['call'] = (...args) => app.call(...args);

const transition = (key: string, status: 'online' | 'offline', items: Array<Partial<MonitoredItem>>): Transition => ({
    id: `1:${key}`,
    key,
    status,
    at: 600_000,
    startedAt: status === 'offline' ? 590_000 : 600_000,
    previousSince: 348_000,
    items: items.map((item, index) => ({
        id: `${key}-${index}`, label: key, target: { type: 'http', target: key }, notify: true, isPublic: true, ...item
    }))
});

before(async () => {
    app = await startApp();
    setPushSender(async (subscription, payload, options) => {
        const status = refused.get(subscription.endpoint);
        if (status) throw Object.assign(new Error('Received unexpected response code'), { statusCode: status });
        sent.push({ endpoint: subscription.endpoint, message: JSON.parse(payload), options });
    });
});
after(() => {
    setPushSender(undefined);
    app.close();
});
beforeEach(() => {
    fs.rmSync(STORE, { force: true });
    sent = [];
    refused = new Map();
});

describe('subscribing a device', () => {
    it('needs a login on every route', async () => {
        for (const [method, url] of [['GET', '/key'], ['POST', '/subscriptions'], ['DELETE', '/subscriptions'], ['POST', '/test']]) {
            assert.equal((await call(method, `/api/push${url}`, undefined, method === 'GET' ? undefined : device('a'))).status, 401);
        }
        assert.deepEqual(listSubscriptions(), []);
    });

    it('hands out one key for the server, and keeps the private half encrypted', async () => {
        const first = await call('GET', '/api/push/key', USER);
        const second = await call('GET', '/api/push/key', ADMIN);

        assert.equal(first.status, 200);
        assert.equal(first.body.publicKey.length, 87);
        assert.equal(second.body.publicKey, first.body.publicKey);

        const stored = JSON.parse(fs.readFileSync(STORE, 'utf-8'));
        assert.equal(stored.vapid.publicKey, first.body.publicKey);
        assert.match(stored.vapid.privateKey, /^ENC:/);
    });

    it('saves a device once, however often it subscribes', async () => {
        assert.equal((await call('POST', '/api/push/subscriptions', ADMIN, device('a'))).status, 201);
        assert.equal((await call('POST', '/api/push/subscriptions', ADMIN, device('a'))).status, 201);
        assert.equal((await call('POST', '/api/push/subscriptions', USER, device('b'))).status, 201);

        assert.deepEqual(
            listSubscriptions().map(({ endpoint, username }) => [endpoint, username]),
            [[device('a').endpoint, 'admin'], [device('b').endpoint, 'user']]
        );
    });

    it('accepts the push services of the browser vendors only', async () => {
        const accepted = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'wns2-by3p.notify.windows.com'];
        for (const host of accepted) {
            assert.equal((await call('POST', '/api/push/subscriptions', ADMIN, device(host, host))).status, 201, host);
        }

        const rejected: unknown[] = [
            device('a', '127.0.0.1'),
            device('a', 'router.lan'),
            device('a', 'fcm.googleapis.com.attacker.test'),
            device('a', 'notfcm.googleapis.com.test'),
            { ...device('a'), endpoint: 'http://fcm.googleapis.com/fcm/send/a' },
            { ...device('a'), endpoint: 'not a url' },
            { ...device('a'), endpoint: `https://fcm.googleapis.com/${'a'.repeat(2100)}` },
            { endpoint: device('a').endpoint },
            { ...device('a'), keys: { p256dh: 'has spaces', auth: 'x' } },
            { ...device('a'), keys: { p256dh: 42, auth: 'x' } },
            {},
            'text'
        ];
        for (const body of rejected) {
            assert.equal((await call('POST', '/api/push/subscriptions', ADMIN, body)).status, 400, JSON.stringify(body));
        }
        assert.equal(listSubscriptions().length, accepted.length);
    });

    it('keeps the newest devices when an account subscribes more than it may', async () => {
        for (let index = 0; index < 22; index++) {
            await call('POST', '/api/push/subscriptions', ADMIN, device(`device-${index}`));
        }
        await call('POST', '/api/push/subscriptions', USER, device('other-account'));

        const mine = listSubscriptions().filter(saved => saved.username === 'admin').map(saved => saved.endpoint);
        assert.equal(mine.length, 20);
        assert.ok(!mine.includes(device('device-0').endpoint));
        assert.ok(mine.includes(device('device-21').endpoint));
        assert.equal(listSubscriptions().filter(saved => saved.username === 'user').length, 1);
    });

    it('lets an account remove its own devices only', async () => {
        await call('POST', '/api/push/subscriptions', ADMIN, device('a'));

        assert.equal((await call('DELETE', '/api/push/subscriptions', USER, { endpoint: device('a').endpoint })).status, 200);
        assert.equal(listSubscriptions().length, 1);

        assert.equal((await call('DELETE', '/api/push/subscriptions', ADMIN, { endpoint: device('a').endpoint })).status, 200);
        assert.equal(listSubscriptions().length, 0);
        assert.equal((await call('DELETE', '/api/push/subscriptions', ADMIN, {})).status, 400);
    });
});

describe('sending a test notification', () => {
    it('reaches the device that asked, signed with the server\'s key', async () => {
        await call('POST', '/api/push/subscriptions', ADMIN, device('a'));
        await call('POST', '/api/push/subscriptions', ADMIN, device('b'));
        const { body: { publicKey } } = await call('GET', '/api/push/key', ADMIN);

        const reply = await call('POST', '/api/push/test', ADMIN, { endpoint: device('a').endpoint });

        assert.equal(reply.status, 200);
        assert.deepEqual(sent.map(push => push.endpoint), [device('a').endpoint]);
        assert.match(sent[0].message.title, /working/);
        assert.equal(sent[0].options.vapidDetails.publicKey, publicKey);
        assert.equal(sent[0].options.urgency, 'high');
    });

    it('names the address the device has the dashboard open on as the contact for the push service', async () => {
        const subscribe = (name: string, headers: Record<string, string>) => fetch(`${app.baseUrl}/api/push/subscriptions`, {
            method: 'POST',
            headers: { cookie: ADMIN, 'content-type': 'application/json', ...headers },
            body: JSON.stringify(device(name))
        });
        const subjectFor = async (name: string): Promise<string> => {
            sent = [];
            await call('POST', '/api/push/test', ADMIN, { endpoint: device(name).endpoint });
            return sent[0].options.vapidDetails.subject;
        };

        // Behind a reverse proxy: the browser says where the page is, the proxy confirms it
        assert.equal((await subscribe('proxied', { origin: 'https://dash.example.com:8443', 'x-forwarded-host': 'dash.example.com:8443' })).status, 201);
        assert.equal(await subjectFor('proxied'), 'https://dash.example.com');

        // Opened on the machine itself: "localhost" is refused by Apple, so the machine's own name stands in
        assert.equal((await subscribe('local', {})).status, 201);
        const local = await subjectFor('local');
        assert.match(local, /^https:\/\/[^/]+$/);
        assert.doesNotMatch(local, /localhost|127\.0\.0\.1/);
        assert.ok([`https://${os.hostname().toLowerCase()}`, 'https://lab-dash.invalid'].includes(local), local);

        // An address the owner chose wins over both
        process.env.VAPID_SUBJECT = 'mailto:admin@example.com';
        try {
            assert.equal(await subjectFor('proxied'), 'mailto:admin@example.com');
        } finally {
            delete process.env.VAPID_SUBJECT;
        }
    });

    it('is refused for a device of another account, or one that is not subscribed', async () => {
        await call('POST', '/api/push/subscriptions', ADMIN, device('a'));

        assert.equal((await call('POST', '/api/push/test', USER, { endpoint: device('a').endpoint })).status, 400);
        assert.equal((await call('POST', '/api/push/test', ADMIN, { endpoint: device('unknown').endpoint })).status, 400);
        assert.deepEqual(sent, []);
    });

    it('says so when the push service refuses, and forgets a device that is gone', async () => {
        await call('POST', '/api/push/subscriptions', ADMIN, device('gone'));
        await call('POST', '/api/push/subscriptions', ADMIN, device('busy'));
        refused.set(device('gone').endpoint, 410);
        refused.set(device('busy').endpoint, 503);

        assert.equal((await call('POST', '/api/push/test', ADMIN, { endpoint: device('gone').endpoint })).status, 502);
        assert.equal((await call('POST', '/api/push/test', ADMIN, { endpoint: device('busy').endpoint })).status, 502);

        // A push service that is having a bad moment does not cost the device its subscription
        assert.deepEqual(listSubscriptions().map(saved => saved.endpoint), [device('busy').endpoint]);
    });
});

describe('notifying about a service', () => {
    const subscribeBoth = async (): Promise<void> => {
        await call('POST', '/api/push/subscriptions', ADMIN, device('admin-phone'));
        await call('POST', '/api/push/subscriptions', USER, device('user-phone'));
    };
    const titlesFor = (name: string): string[] => (
        sent.filter(push => push.endpoint === device(name).endpoint).map(push => push.message.title)
    );

    it('tells every account that can see the service that it went down', async () => {
        await subscribeBoth();

        await notifyTransitions([transition('Jellyfin', 'offline', [{}])]);

        assert.deepEqual(titlesFor('admin-phone'), ['Jellyfin is down']);
        assert.deepEqual(titlesFor('user-phone'), ['Jellyfin is down']);
        // The device writes the time itself, in its own format
        assert.equal(sent[0].message.since, 590_000);
        assert.equal(sent[0].message.body, undefined);
    });

    it('says how long the service was down when it comes back, replacing the earlier notification', async () => {
        await subscribeBoth();

        await notifyTransitions([transition('Jellyfin', 'offline', [{}])]);
        await notifyTransitions([transition('Jellyfin', 'online', [{}])]);

        assert.deepEqual(titlesFor('admin-phone'), ['Jellyfin is down', 'Jellyfin is back up']);
        const [down, up] = sent.filter(push => push.endpoint === device('admin-phone').endpoint);
        assert.equal(up.message.body, 'Was down for 4m 12s');
        assert.equal(up.message.tag, down.message.tag);
        assert.equal(up.options.topic, down.options.topic);
        assert.match(up.options.topic!, /^[A-Za-z0-9_-]{1,32}$/);
    });

    it('keeps services hidden from guests away from accounts that are not admins', async () => {
        await subscribeBoth();

        await notifyTransitions([transition('Vault', 'offline', [{ isPublic: false }])]);

        assert.deepEqual(titlesFor('admin-phone'), ['Vault is down']);
        assert.deepEqual(titlesFor('user-phone'), []);
    });

    it('names the service after the shortcut the account can see', async () => {
        await subscribeBoth();

        await notifyTransitions([transition('nas', 'offline', [{ label: 'NAS admin', isPublic: false }, { label: 'Files' }])]);

        assert.deepEqual(titlesFor('admin-phone'), ['NAS admin is down']);
        assert.deepEqual(titlesFor('user-phone'), ['Files is down']);
    });

    it('stays silent for services nobody asked to be told about', async () => {
        await subscribeBoth();

        await notifyTransitions([transition('Quiet', 'offline', [{ notify: false }])]);

        assert.deepEqual(sent, []);
    });

    it('sums up services that changed together in one notification', async () => {
        await subscribeBoth();

        await notifyTransitions([
            transition('Jellyfin', 'offline', [{}]),
            transition('Sonarr', 'offline', [{}]),
            transition('Vault', 'offline', [{ isPublic: false }])
        ]);

        const [toAdmin] = sent.filter(push => push.endpoint === device('admin-phone').endpoint);
        assert.equal(toAdmin.message.title, '3 services are down');
        assert.equal(toAdmin.message.body, 'Jellyfin, Sonarr, Vault');
        assert.equal(toAdmin.options.topic, undefined);
        assert.deepEqual(titlesFor('user-phone'), ['2 services are down']);

        sent = [];
        await notifyTransitions([transition('Jellyfin', 'online', [{}]), transition('Sonarr', 'offline', [{}])]);
        assert.equal(sent[0].message.title, '2 services changed status');
        assert.equal(sent[0].message.body, 'Down: Sonarr. Back up: Jellyfin');
    });

    it('drops the devices of an account that no longer exists', async () => {
        await subscribeBoth();
        const stored = JSON.parse(fs.readFileSync(STORE, 'utf-8'));
        stored.subscriptions.push({ ...device('ghost-phone'), username: 'deleted-account', createdAt: 1 });
        fs.writeFileSync(STORE, JSON.stringify(stored));

        await notifyTransitions([transition('Jellyfin', 'offline', [{}])]);

        assert.deepEqual(titlesFor('ghost-phone'), []);
        assert.ok(!listSubscriptions().some(saved => saved.username === 'deleted-account'));
    });

    it('waits a moment so that services failing together arrive as one notification', async () => {
        await subscribeBoth();
        const monitor = new UptimeMonitor({ stateFile: null, listItems: () => [] });
        const listeners: Array<(change: Transition) => void> = [];
        monitor.onTransition = listener => {
            listeners.push(listener);
            return () => undefined;
        };
        const stop = startPushNotifications(monitor, 20);

        listeners[0](transition('Jellyfin', 'offline', [{}]));
        listeners[0](transition('Sonarr', 'offline', [{}]));
        listeners[0](transition('Quiet', 'offline', [{ notify: false }]));
        assert.deepEqual(sent, []);

        for (let waited = 0; sent.length < 2 && waited < 400; waited++) await sleep(5);
        stop();

        assert.deepEqual(titlesFor('admin-phone'), ['2 services are down']);
    });
});
