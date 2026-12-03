import { DashApi } from '../api/dash-api';

/**
 * Whether this browser can be sent notifications while the dashboard is closed:
 * - insecure: the page is not served over HTTPS (or from localhost), where browsers allow neither service workers nor push
 * - ios-needs-install: an iPhone or iPad only allows it for a web app added to the Home Screen
 * - denied: the user blocked notifications for this site
 */
export type PushSupport = 'supported' | 'insecure' | 'ios-needs-install' | 'unsupported' | 'denied';

const SERVICE_WORKER_URL = '/sw.js';

const isIos = (): boolean => (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // An iPad says it is a Mac, but a Mac has no touch screen
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
);

const isInstalled = (): boolean => (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
);

export const getPushSupport = (): PushSupport => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'unsupported';
    if (!window.isSecureContext) return 'insecure';
    if (isIos() && !isInstalled()) return 'ios-needs-install';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return 'supported';
};

/** The server's key in the form `pushManager.subscribe` takes it. */
export const decodeKey = (base64Url: string): Uint8Array => {
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
};

const sameKey = (current: ArrayBuffer | null | undefined, wanted: Uint8Array): boolean => {
    if (!current) return false;
    const bytes = new Uint8Array(current);
    return bytes.length === wanted.length && bytes.every((byte, index) => byte === wanted[index]);
};

const currentSubscription = async (): Promise<PushSubscription | null> => {
    const registration = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
    return (await registration?.pushManager.getSubscription()) ?? null;
};

/** True when this device is subscribed and allowed to show notifications. */
export const isPushEnabled = async (): Promise<boolean> => {
    if (getPushSupport() !== 'supported' || Notification.permission !== 'granted') return false;
    return Boolean(await currentSubscription());
};

/**
 * Subscribes this device. Call it straight from a click: browsers only show the
 * permission prompt in answer to one. Rejects with a message meant for the user.
 */
export const enablePush = async (): Promise<void> => {
    // First, before anything else is awaited, or Safari no longer counts it as the answer to the click
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        throw new Error('Notifications were not allowed. You can allow them in your browser\'s settings for this site.');
    }

    const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
    await navigator.serviceWorker.ready;

    const key = decodeKey(await DashApi.getPushKey());
    let subscription = await registration.pushManager.getSubscription();
    // Made for another server key, e.g. before the config folder was replaced: the server could not use it
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
        await subscription.unsubscribe();
        subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

    await DashApi.savePushSubscription(subscription.toJSON());
};

/** Stops notifications on this device, here and on the server. */
export const disablePush = async (): Promise<void> => {
    if (getPushSupport() === 'insecure' || !('serviceWorker' in navigator)) return;

    const subscription = await currentSubscription();
    if (!subscription) return;

    // If the server cannot be told, it finds out when the push service refuses the next notification
    await DashApi.deletePushSubscription(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe();
};

/**
 * Hands the server this device's subscription again. Browsers replace a
 * subscription now and then, and the server may have lost its list.
 */
export const syncPushSubscription = async (): Promise<void> => {
    try {
        if (getPushSupport() !== 'supported' || Notification.permission !== 'granted') return;

        const subscription = await currentSubscription();
        if (subscription) await DashApi.savePushSubscription(subscription.toJSON());
    } catch (error) {
        console.error('Could not refresh the notification subscription:', error);
    }
};

/** Asks the server for a notification on this device. */
export const sendTestPush = async (): Promise<void> => {
    const subscription = await currentSubscription();
    if (!subscription) throw new Error('This device is not subscribed');

    await DashApi.sendTestPush(subscription.endpoint);
};
