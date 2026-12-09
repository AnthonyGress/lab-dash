import { checkHealth, healthKey, HealthTarget, INTERNET_CHECK_HOST, resolveHealthTarget } from '../../services/health';
import { Audience, monitor } from '../../services/monitor';
import { isAdmin, Principal, RealtimeError, resolveItem } from '../access';
import { PollerHub } from '../hub';
import { Registry } from '../registry';

const TWO_MINUTES_MS = 2 * 60 * 1000;
// The monitor says when something changed; this only catches a missed call
const SAFETY_INTERVAL_MS = 60_000;
// One round of checks finishes within moments of each other: the list is sent once for all of them
const OVERVIEW_DELAY_MS = 1000;

const UPTIME_WIDGET_TYPES = ['uptime-widget'];
const AUDIENCES: Audience[] = ['admin', 'public'];

const audienceOf = (principal: Principal): Audience => (isAdmin(principal) ? 'admin' : 'public');

/**
 * The health check of an item. The target comes from the saved item, never from
 * the client, so this cannot be used to probe arbitrary hosts.
 */
const targetOf = (principal: Principal, itemId: string | undefined): HealthTarget => {
    const target = resolveHealthTarget(resolveItem(principal, itemId, 'any'));

    if (target === 'disabled') throw new RealtimeError('BAD_REQUEST', 'Health check is disabled for this item');
    if (!target) throw new RealtimeError('BAD_REQUEST', 'Item has no valid health check target');
    return target;
};

const known = <T>(value: T | undefined): T => {
    if (value === undefined) throw new RealtimeError('UNAVAILABLE', 'This service is not being checked yet');
    return value;
};

export const registerHealthTopics = (registry: Registry): void => {
    // The online/offline dot on a shortcut. Only changes when the service does, so it is cheap to watch.
    registry.topic('service.health', (principal, itemId) => {
        const target = targetOf(principal, itemId);

        return {
            // Shortcuts that point at the same service share one check
            key: `service.health:${healthKey(target)}`,
            intervalMs: SAFETY_INTERVAL_MS,
            read: async () => known(await monitor.status(target))
        };
    });

    // Recent checks, uptime and response time of one service, for the details behind the dot
    registry.topic('service.uptime', (principal, itemId) => {
        const target = targetOf(principal, itemId);

        return {
            key: `service.uptime:${healthKey(target)}`,
            intervalMs: SAFETY_INTERVAL_MS,
            read: async () => known(await monitor.uptime(target))
        };
    });

    // Every monitored service the viewer may see, for the Uptime widget
    registry.topic('uptime.overview', (principal, itemId) => {
        resolveItem(principal, itemId, UPTIME_WIDGET_TYPES);
        const audience = audienceOf(principal);

        return {
            key: `uptime.overview:${audience}`,
            intervalMs: SAFETY_INTERVAL_MS,
            read: async () => {
                await monitor.firstChecks();
                return monitor.overview(audience);
            }
        };
    });

    // Services that just went down or came back, for the toasts. Open to everyone,
    // but guests only hear about services they can see.
    registry.topic('service.alerts', principal => {
        const audience = audienceOf(principal);

        return {
            key: `service.alerts:${audience}`,
            intervalMs: SAFETY_INTERVAL_MS,
            read: async () => monitor.alerts(audience)
        };
    });

    // Whether the server itself can reach the internet. Open to everyone, like the page it is shown on.
    registry.topic('internet.status', () => ({
        key: 'internet.status',
        intervalMs: TWO_MINUTES_MS,
        read: async () => ({ status: await checkHealth(INTERNET_CHECK_HOST, 'ping') })
    }));
};

/**
 * Sends what the monitor finds to everyone watching, the moment it finds it.
 * @returns the function that stops doing so
 */
export const pushMonitorChanges = (hub: PollerHub): (() => void) => {
    let overviewTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshOverview = (): void => {
        clearTimeout(overviewTimer);
        overviewTimer = undefined;
        for (const audience of AUDIENCES) hub.refresh(`uptime.overview:${audience}`);
    };

    const stopChanges = monitor.onChange(key => {
        hub.refresh(`service.health:${key}`);
        hub.refresh(`service.uptime:${key}`);

        if (!overviewTimer) {
            overviewTimer = setTimeout(refreshOverview, OVERVIEW_DELAY_MS);
            overviewTimer.unref();
        }
    });
    const stopTransitions = monitor.onTransition(() => {
        refreshOverview();
        for (const audience of AUDIENCES) hub.refresh(`service.alerts:${audience}`);
    });

    return () => {
        clearTimeout(overviewTimer);
        stopChanges();
        stopTransitions();
    };
};
