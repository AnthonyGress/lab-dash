import axios, { AxiosResponse } from 'axios';
import fs from 'fs';
import http from 'http';
import os from 'os';

import { RealtimeError } from '../realtime/access';

/** One row of the Docker widget. */
export type DockerContainer = {
    /** Full container id; what the actions take */
    id: string;
    name: string;
    /** Docker's state: created, running, paused, restarting, exited, removing or dead */
    state: string;
    /** Docker's own wording, e.g. "Up 2 hours" or "Exited (0) 3 days ago" */
    status: string;
    /** Set on the container Lab Dash itself runs in */
    self?: true;
};

export type DockerAction = 'start' | 'stop' | 'restart';

/** Where the Docker daemon listens: a unix socket, or HTTP on a host (a socket proxy, usually). */
export type DockerEndpoint = { socketPath: string } | { baseURL: string };

const DEFAULT_SOCKET = '/var/run/docker.sock';
const DEFAULT_TCP_PORT = 2375;
const LIST_TIMEOUT_MS = 5000;
// A stop waits for the container's own grace period, and a restart is a stop plus a start
const ACTION_TIMEOUT_MS = 120_000;
const MAX_MESSAGE_LENGTH = 300;

const TCP_HOST = /^tcp:\/\/(\[[0-9a-fA-F:.]+\]|[^\s/:?#@[\]]+)(?::(\d{1,5}))?\/?$/;

/**
 * Reads DOCKER_HOST the way the docker command line does, for the two forms the
 * widget supports. Read on every request, so a change needs no code reload.
 */
export const parseDockerHost = (value: string | undefined = process.env.DOCKER_HOST): DockerEndpoint => {
    const host = value?.trim();
    if (!host) return { socketPath: DEFAULT_SOCKET };

    if (host.startsWith('unix://')) {
        const socketPath = host.slice('unix://'.length);
        if (socketPath.startsWith('/') && socketPath.length > 1) return { socketPath };
    }

    const tcp = TCP_HOST.exec(host);
    const port = tcp?.[2] === undefined ? DEFAULT_TCP_PORT : Number(tcp[2]);
    if (tcp && port >= 1 && port <= 65535) return { baseURL: `http://${tcp[1]}:${port}` };

    throw new RealtimeError(
        'UNAVAILABLE',
        'DOCKER_HOST must look like unix:///var/run/docker.sock or tcp://host:2375'
    );
};

const UNREACHABLE_CODES = new Set([
    'ENOENT', 'ENOTSOCK', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'
]);
const DENIED_CODES = new Set(['EACCES', 'EPERM']);
const TIMEOUT_CODES = new Set(['ECONNABORTED', 'ETIMEDOUT', 'ERR_CANCELED']);

/**
 * Says why Docker could not be reached. Nothing is logged: a dashboard without
 * Docker access fails here on every poll, and the widget already shows the reason.
 */
const describeFailure = (endpoint: DockerEndpoint, error: unknown, timedOut: string): RealtimeError => {
    const where = 'socketPath' in endpoint ? endpoint.socketPath : endpoint.baseURL;
    const { code } = error as { code?: string };

    if (code && UNREACHABLE_CODES.has(code)) {
        return new RealtimeError(
            'UNAVAILABLE',
            `Docker is not reachable at ${where}. ` +
            `Mount ${DEFAULT_SOCKET} into the Lab Dash container or set DOCKER_HOST.`
        );
    }
    if (code && DENIED_CODES.has(code)) {
        return new RealtimeError('UNAVAILABLE', `Lab Dash is not allowed to use the Docker socket at ${where}`);
    }
    if (code && TIMEOUT_CODES.has(code)) return new RealtimeError('UNAVAILABLE', timedOut);

    return new RealtimeError('UNAVAILABLE', `Docker request failed${code ? ` (${code})` : ''}`);
};

/**
 * Turns an error answer into a message. Docker's own wording is passed on (it is
 * the useful part, e.g. "port is already allocated"): only admins get this far.
 */
const describeStatus = ({ status, data }: AxiosResponse): RealtimeError => {
    const message = typeof data?.message === 'string' ? data.message.trim() : '';
    if (message) return new RealtimeError('UNAVAILABLE', message.slice(0, MAX_MESSAGE_LENGTH));

    if (status === 403) {
        return new RealtimeError(
            'UNAVAILABLE',
            'Docker refused the request. A socket proxy has to allow listing, starting and stopping containers.'
        );
    }
    return new RealtimeError('UNAVAILABLE', `Docker answered with status ${status}`);
};

// A connection kept open would be dead after the daemon restarts, and the next poll would fail on it
const agent = new http.Agent({ keepAlive: false });

const request = async (
    method: 'GET' | 'POST',
    url: string,
    options: { timeout: number; timedOut: string; signal?: AbortSignal }
): Promise<AxiosResponse> => {
    const endpoint = parseDockerHost();

    try {
        return await axios.request({
            method,
            url,
            // Needed with a socket too: the request still has to be a full URL
            baseURL: 'socketPath' in endpoint ? 'http://localhost' : endpoint.baseURL,
            socketPath: 'socketPath' in endpoint ? endpoint.socketPath : undefined,
            httpAgent: agent,
            timeout: options.timeout,
            signal: options.signal,
            // The daemon is addressed directly, whatever HTTP_PROXY says
            proxy: false,
            maxRedirects: 0,
            validateStatus: () => true
        });
    } catch (error) {
        throw describeFailure(endpoint, error, options.timedOut);
    }
};

const SHORT_ID_LENGTH = 12;

// Docker lists a container's own name as "/name"; legacy links add "/other/alias" entries
const nameOf = (names: unknown, id: string): string => {
    const all = Array.isArray(names) ? names.filter((name): name is string => typeof name === 'string') : [];
    const own = all.find(name => name.lastIndexOf('/') === 0) ?? all[0];
    return own?.replace(/^\//, '') || id.slice(0, SHORT_ID_LENGTH);
};

/** Every container on the daemon, running or not, sorted by name. */
export const listContainers = async (signal?: AbortSignal, ownId?: string): Promise<DockerContainer[]> => {
    const response = await request('GET', '/containers/json?all=true', {
        timeout: LIST_TIMEOUT_MS,
        timedOut: 'Docker did not answer in time',
        signal
    });

    if (response.status !== 200) throw describeStatus(response);
    if (!Array.isArray(response.data)) {
        throw new RealtimeError('UNAVAILABLE', 'The configured address did not answer like a Docker daemon');
    }

    return response.data
        .filter(entry => typeof entry?.Id === 'string' && entry.Id)
        .map((entry): DockerContainer => ({
            id: entry.Id,
            name: nameOf(entry.Names, entry.Id),
            state: typeof entry.State === 'string' ? entry.State : 'unknown',
            status: typeof entry.Status === 'string' ? entry.Status : '',
            ...(ownId !== undefined && entry.Id.startsWith(ownId) ? { self: true as const } : {})
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
};

/** Starts, stops or restarts a container. `id` must already be validated: it goes into the path. */
export const containerAction = async (id: string, action: DockerAction): Promise<void> => {
    // No `t` parameter: the container keeps the stop grace period it was created with
    const response = await request('POST', `/containers/${id}/${action}`, {
        timeout: ACTION_TIMEOUT_MS,
        timedOut: 'Docker has not finished yet. The list will update when it does.'
    });

    // 304: the container is already in the state that was asked for
    if ((response.status >= 200 && response.status < 300) || response.status === 304) return;
    if (response.status === 404) {
        throw new RealtimeError('NOT_FOUND', 'Container not found. It may have been removed.');
    }
    throw describeStatus(response);
};

/**
 * Works out which container this process runs in, from the files Docker mounts
 * into every container out of that container's own directory. Falls back to the
 * hostname, which is the short id unless it was overridden.
 */
export const findOwnContainerId = (mountinfo: string, hostname: string): string | undefined => {
    const mounted = /\/containers\/([0-9a-f]{64})\/(?:hostname|hosts|resolv\.conf)\s/.exec(mountinfo);
    if (mounted) return mounted[1];

    return /^[0-9a-f]{12}$/.test(hostname) ? hostname : undefined;
};

let ownContainerId: { id: string | undefined } | undefined;

/** The id (or id prefix) of Lab Dash's own container; undefined when it is not in one, or it cannot be told. */
export const detectOwnContainerId = (): string | undefined => {
    if (!ownContainerId) {
        let mountinfo = '';
        try {
            mountinfo = fs.readFileSync('/proc/self/mountinfo', 'utf-8');
        } catch {
            // Not Linux, or /proc is not readable: fall back to the hostname
        }
        ownContainerId = { id: findOwnContainerId(mountinfo, os.hostname()) };
    }
    return ownContainerId.id;
};
