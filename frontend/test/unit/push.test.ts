/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DashApi } from '../../src/api/dash-api';
import { decodeKey, disablePush, enablePush, getPushSupport, isPushEnabled, sendTestPush, syncPushSubscription } from '../../src/notifications/push';

vi.mock('../../src/api/dash-api', () => ({
    DashApi: {
        getPushKey: vi.fn(),
        savePushSubscription: vi.fn(),
        deletePushSubscription: vi.fn(),
        sendTestPush: vi.fn()
    }
}));

// 65 bytes, as a real server key decodes to
const SERVER_KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const OTHER_KEY = 'BOcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';

type Permission = 'default' | 'granted' | 'denied';

type Browser = {
    secure?: boolean;
    permission?: Permission;
    /** What the user answers to the permission prompt */
    answer?: Permission;
    /** Key of the subscription this browser already has, if any */
    subscribedWith?: string;
    userAgent?: string;
    standalone?: boolean;
    push?: boolean;
};

const fakeSubscription = (key: string) => ({
    endpoint: 'https://fcm.googleapis.com/fcm/send/device',
    options: { applicationServerKey: decodeKey(key).buffer },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/device', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => true)
});

/** Stands in for the parts of a browser the push helpers touch. */
const browser = ({ secure = true, permission = 'default', answer = 'granted', subscribedWith, userAgent, standalone = false, push = true }: Browser = {}) => {
    let subscription: ReturnType<typeof fakeSubscription> | null = subscribedWith ? fakeSubscription(subscribedWith) : null;
    const existing = subscription;

    const pushManager = {
        getSubscription: vi.fn(async () => subscription),
        subscribe: vi.fn(async (options: { applicationServerKey: Uint8Array }) => {
            subscription = fakeSubscription(SERVER_KEY);
            subscription.options.applicationServerKey = options.applicationServerKey.buffer as ArrayBuffer;
            return subscription;
        })
    };
    const registration = { pushManager };
    const serviceWorker = {
        register: vi.fn(async () => registration),
        getRegistration: vi.fn(async () => registration),
        ready: Promise.resolve(registration)
    };
    const notification = {
        permission,
        requestPermission: vi.fn(async () => {
            notification.permission = answer;
            return answer;
        })
    };

    vi.stubGlobal('isSecureContext', secure);
    vi.stubGlobal('Notification', push ? notification : undefined);
    vi.stubGlobal('PushManager', push ? class {} : undefined);
    if (!push) {
        delete (window as unknown as Record<string, unknown>).PushManager;
        delete (window as unknown as Record<string, unknown>).Notification;
    }
    vi.stubGlobal('matchMedia', () => ({ matches: standalone }));
    vi.stubGlobal('navigator', {
        userAgent: userAgent ?? 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0',
        platform: 'Linux',
        maxTouchPoints: 0,
        ...(push ? { serviceWorker } : {})
    });

    return { pushManager, serviceWorker, notification, existing };
};

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';

beforeEach(() => {
    vi.mocked(DashApi.getPushKey).mockResolvedValue(SERVER_KEY);
    vi.mocked(DashApi.savePushSubscription).mockResolvedValue(undefined);
    vi.mocked(DashApi.deletePushSubscription).mockResolvedValue(undefined);
    vi.mocked(DashApi.sendTestPush).mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('getPushSupport', () => {
    it('explains why push cannot work here', () => {
        browser({ secure: false });
        expect(getPushSupport()).toBe('insecure');

        browser({ push: false });
        expect(getPushSupport()).toBe('unsupported');

        browser({ permission: 'denied' });
        expect(getPushSupport()).toBe('denied');

        browser();
        expect(getPushSupport()).toBe('supported');
    });

    it('asks for the app to be installed on an iPhone, and works once it is', () => {
        browser({ userAgent: IPHONE, push: false });
        expect(getPushSupport()).toBe('ios-needs-install');

        browser({ userAgent: IPHONE, standalone: true });
        expect(getPushSupport()).toBe('supported');
    });
});

describe('decodeKey', () => {
    it('reads the URL-safe base64 the server hands out', () => {
        expect(decodeKey(SERVER_KEY)).toHaveLength(65);
        expect(Array.from(decodeKey('_-8'))).toEqual([255, 239]);
    });
});

describe('enablePush', () => {
    it('asks for permission first, subscribes with the server key and tells the server', async () => {
        const { notification, serviceWorker, pushManager } = browser();

        await enablePush();

        expect(notification.requestPermission).toHaveBeenCalledOnce();
        expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js');
        expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: decodeKey(SERVER_KEY) });
        expect(DashApi.savePushSubscription).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/fcm/send/device' }));
        expect(await isPushEnabled()).toBe(true);
    });

    it('stops with a message, and registers nothing, when the user says no', async () => {
        const { serviceWorker } = browser({ answer: 'denied' });

        await expect(enablePush()).rejects.toThrow(/not allowed/);

        expect(serviceWorker.register).not.toHaveBeenCalled();
        expect(DashApi.savePushSubscription).not.toHaveBeenCalled();
    });

    it('keeps a subscription made for this server', async () => {
        const { pushManager } = browser({ permission: 'granted', subscribedWith: SERVER_KEY });

        await enablePush();

        expect(pushManager.subscribe).not.toHaveBeenCalled();
        expect(DashApi.savePushSubscription).toHaveBeenCalledOnce();
    });

    it('replaces a subscription made for another server key', async () => {
        const { pushManager, existing } = browser({ permission: 'granted', subscribedWith: OTHER_KEY });

        await enablePush();

        expect(existing!.unsubscribe).toHaveBeenCalledOnce();
        expect(pushManager.subscribe).toHaveBeenCalledOnce();
    });
});

describe('an enabled device', () => {
    it('hands its subscription to the server again when the app starts', async () => {
        browser({ permission: 'granted', subscribedWith: SERVER_KEY });
        await syncPushSubscription();
        expect(DashApi.savePushSubscription).toHaveBeenCalledOnce();
    });

    it('does not bother the server from a device that never subscribed, or where push cannot work', async () => {
        browser({ permission: 'granted' });
        await syncPushSubscription();
        browser({ permission: 'default', subscribedWith: SERVER_KEY });
        await syncPushSubscription();
        browser({ secure: false });
        await syncPushSubscription();

        expect(DashApi.savePushSubscription).not.toHaveBeenCalled();
        expect(await isPushEnabled()).toBe(false);
    });

    it('asks for a test notification for its own endpoint', async () => {
        browser({ permission: 'granted', subscribedWith: SERVER_KEY });
        await sendTestPush();
        expect(DashApi.sendTestPush).toHaveBeenCalledWith('https://fcm.googleapis.com/fcm/send/device');

        browser({ permission: 'granted' });
        await expect(sendTestPush()).rejects.toThrow(/not subscribed/);
    });

    it('is forgotten by the server and the browser when turned off, even if the server cannot be reached', async () => {
        const { existing } = browser({ permission: 'granted', subscribedWith: SERVER_KEY });
        vi.mocked(DashApi.deletePushSubscription).mockRejectedValue(new Error('offline'));

        await disablePush();

        expect(DashApi.deletePushSubscription).toHaveBeenCalledWith('https://fcm.googleapis.com/fcm/send/device');
        expect(existing!.unsubscribe).toHaveBeenCalledOnce();
    });

    it('has nothing to turn off over plain HTTP', async () => {
        browser({ secure: false });
        await disablePush();
        expect(DashApi.deletePushSubscription).not.toHaveBeenCalled();
    });
});
