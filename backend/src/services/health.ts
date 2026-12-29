import axios from 'axios';
import { execFile } from 'child_process';
import { isIP } from 'net';

import { healthCheckAgents } from './tls';

export type HealthStatus = 'online' | 'offline';
export type HealthCheckType = 'http' | 'ping';

/** What is contacted to tell whether a service answers. */
export type HealthTarget = { type: HealthCheckType; target: string };

/** One check: whether the service answered, and how long that took. */
export type ProbeResult = { online: boolean; ms: number };

// Host pinged to detect internet connectivity
export const INTERNET_CHECK_HOST = '8.8.8.8';

const isHttpUrl = (value: string): boolean => {
    try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
        return false;
    }
};

/** Names a target. Shortcuts that point at the same service share one check. */
export const healthKey = ({ type, target }: HealthTarget): string => `${type}:${target}`;

/**
 * The health check saved on a dashboard item: 'disabled' when it was turned off,
 * undefined when the item has nothing that can be checked.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const resolveHealthTarget = (item: Record<string, any>): HealthTarget | 'disabled' | undefined => {
    // Group children keep these fields on the item itself
    const target = item.config?.healthUrl || item.healthUrl || item.url;
    const savedType = item.config?.healthCheckType || item.healthCheckType;
    if (savedType === 'none') return 'disabled';

    const type: HealthCheckType = savedType === 'ping' ? 'ping' : 'http';
    if (typeof target !== 'string' || !target || (type === 'http' && !isHttpUrl(target))) return undefined;

    return { type, target };
};

const isValidHostname = (hostname: string): boolean => {
    if (hostname.length === 0 || hostname.length > 253) {
        return false;
    }

    if (isIP(hostname) !== 0) {
        return true;
    }

    return hostname.split('.').every((label) => (
        /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label)
    ));
};

// Helper function to ping a hostname. Resolves to the round trip in milliseconds
// when ping reports one, true when it answered without one, false when it did not answer
const pingHost = (hostname: string): Promise<number | boolean> => {
    return new Promise((resolve) => {
        if (!isValidHostname(hostname)) {
            resolve(false);
            return;
        }

        execFile('ping', ['-c', '1', '-W', '1', hostname], (error, stdout) => {
            if (error) {
                resolve(false);
                return;
            }

            const roundTrip = /time[=<]\s*([\d.]+)\s*ms/.exec(String(stdout));
            resolve(roundTrip ? Number(roundTrip[1]) : true);
        });
    });
};

/**
 * Contacts a service once. For ping checks the target is a hostname, otherwise a URL.
 * Never throws: any failure counts as not online.
 */
export const probe = async (
    target: string,
    type: HealthCheckType = 'http',
    signal?: AbortSignal
): Promise<ProbeResult> => {
    const startedAt = performance.now();
    const elapsed = (): number => Math.round(performance.now() - startedAt);

    if (type === 'ping') {
        const answer = await pingHost(target);
        // Ping's own figure leaves out the time it took to start the process
        return { online: answer !== false, ms: typeof answer === 'number' ? Math.round(answer) : elapsed() };
    }

    try {
        const response = await axios.get(target, {
            timeout: 10000, // 10 seconds to handle slower services
            ...healthCheckAgents,
            // Only the status counts: the body, which can be megabytes, is never downloaded.
            // Not a HEAD request, because some services do not answer those
            responseType: 'stream',
            decompress: false,
            validateStatus: () => true, // Accept any HTTP status code
            signal
        });
        const ms = elapsed();
        response.data.on('error', () => {}); // Hanging up early is not a failure
        response.data.destroy();

        return { online: response.status >= 200 && response.status < 400, ms };
    } catch {
        return { online: false, ms: elapsed() };
    }
};

/** Whether a service answers. Never throws: any failure counts as offline. */
export const checkHealth = async (
    target: string,
    type: HealthCheckType = 'http',
    signal?: AbortSignal
): Promise<HealthStatus> => (await probe(target, type, signal)).online ? 'online' : 'offline';
