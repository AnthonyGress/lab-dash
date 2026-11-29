import { setTimeout as sleep } from 'timers/promises';

import { containerAction, detectOwnContainerId, DockerAction, listContainers } from '../../services/docker';
import { RealtimeError, resolveItem } from '../access';
import { MethodContext, Registry } from '../registry';

const DOCKER_WIDGET_TYPES = ['docker-widget'];

// One daemon per install, so every Docker widget shares one poller
const KEY = 'docker.containers';
const INTERVAL_MS = 10_000;
const CONTAINER_ID = /^[0-9a-f]{64}$/;
// How long a restart of Lab Dash's own container is given to be refused
const OWN_RESTART_GRACE_MS = 1000;

/**
 * The container list names what runs on the host, and the actions control it, so
 * everything here is for admins only: even reading asks for write access, which a
 * public item does not give to guests.
 */
export const registerDockerTopics = (
    registry: Registry,
    ownContainerId: () => string | undefined = detectOwnContainerId
): void => {
    const isOwn = (id: string): boolean => {
        const own = ownContainerId();
        return own !== undefined && id.startsWith(own);
    };

    const action = (name: DockerAction) => async ({ principal, itemId, params, hub }: MethodContext) => {
        resolveItem(principal, itemId, DOCKER_WIDGET_TYPES, 'write');

        // The id goes into the request path, so only a full container id gets through
        const id = params && typeof params === 'object' ? (params as Record<string, unknown>).id : undefined;
        if (typeof id !== 'string' || !CONTAINER_ID.test(id)) {
            throw new RealtimeError('BAD_REQUEST', 'Container id is required');
        }

        const own = isOwn(id);
        if (own && name === 'stop') {
            throw new RealtimeError(
                'BAD_REQUEST',
                'Lab Dash runs in this container. Stopped from here, it could not be started again from the dashboard.'
            );
        }

        try {
            if (own && name === 'restart') {
                // This process is the one being restarted: it can wait for a refusal, not for the end
                const request = containerAction(id, name);
                const refusal = await Promise.race([
                    request.then(() => undefined, (error: unknown) => error),
                    sleep(OWN_RESTART_GRACE_MS, undefined, { ref: false })
                ]);
                if (refusal) throw refusal;
            } else {
                await containerAction(id, name);
            }
        } finally {
            // Also after a failure: a restart that could not start again has still stopped the container
            hub.refresh(KEY);
        }

        return { success: true };
    };

    // Every container on the Docker daemon, with its state
    registry.topic('docker.containers', (principal, itemId) => {
        resolveItem(principal, itemId, DOCKER_WIDGET_TYPES, 'write');

        return {
            key: KEY,
            intervalMs: INTERVAL_MS,
            read: async signal => ({ containers: await listContainers(signal, ownContainerId()) })
        };
    });

    registry
        .method('docker.start', action('start'))
        .method('docker.stop', action('stop'))
        .method('docker.restart', action('restart'));
};
