// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { after, afterEach, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { createRegistry } from '../../src/realtime';
import { Principal } from '../../src/realtime/access';
import { PollerHub, Subscriber } from '../../src/realtime/hub';
import { Registry } from '../../src/realtime/registry';
import { registerDockerTopics } from '../../src/realtime/topics/docker';
import { updateConfig } from '../../src/services/config-store';
import { Fake, json, startFake } from '../helpers/fake-upstream';

const ADMIN: Principal = { username: 'admin', role: 'admin' };
const USER: Principal = { username: 'user', role: 'user' };
const GUEST: Principal = undefined;

const WEB = 'a'.repeat(64);
const DB = 'b'.repeat(64);
// The container the dashboard itself runs in, as far as these tests are concerned
const OWN = 'c'.repeat(64);

const registry = new Registry();
registerDockerTopics(registry, () => OWN);

const hub = new PollerHub();
const signal = new AbortController().signal;

const read = (itemId = 'docker'): Promise<any> => registry.resolveTopic('docker.containers', ADMIN, itemId).read(signal);
const callAs = (principal: Principal, method: string, itemId: string, params?: unknown): Promise<unknown> => (
    registry.call(method, { principal, itemId, params, hub })
);

const addItem = (id: string, adminOnly: boolean): void => {
    updateConfig(draft => {
        draft.layout.desktop = draft.layout.desktop.filter(item => item.id !== id);
        draft.layout.desktop.push({ id, label: id, type: 'docker-widget', adminOnly });
    });
};

const until = async (condition: () => boolean, timeoutMs = 2000): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    while (!condition()) {
        if (Date.now() > deadline) throw new Error('Condition was not met in time');
        await sleep(5);
    }
};

const recorder = () => {
    const seen = { data: [] as any[], errors: [] as string[] };
    const subscriber: Subscriber = {
        onData: data => seen.data.push(JSON.parse(data)),
        onError: message => seen.errors.push(message)
    };
    return { seen, subscriber };
};

describe('Docker containers', () => {
    let fake: Fake;
    let fakeHost: string;
    let containers: unknown = [];
    // What the daemon answers to start, stop and restart; 204 unless a test says otherwise
    let answerAction: (response: http.ServerResponse) => void;
    const paths = () => fake.seen.map(request => `${request.method} ${request.url}`);

    before(async () => {
        fake = await startFake((request, response) => {
            if (request.method === 'GET' && request.url.split('?')[0] === '/containers/json') {
                json(response, containers);
            } else {
                answerAction(response);
            }
        });
        fakeHost = `tcp://127.0.0.1:${fake.port}`;
        addItem('docker', true);
        addItem('docker-public', false);
    });

    // Never the machine's real Docker: every test talks to the fake, or to an address it names
    const reset = () => {
        process.env.DOCKER_HOST = fakeHost;
        answerAction = response => response.writeHead(204).end();
        fake.seen.length = 0;
    };
    before(reset);
    afterEach(reset);

    after(() => {
        delete process.env.DOCKER_HOST;
        hub.close();
        fake.server.close();
    });

    it('lists every container by name, with its state and nothing else', async () => {
        containers = [
            { Id: WEB, Names: ['/web'], Image: 'nginx:1.27', State: 'running', Status: 'Up 2 hours', Ports: [{ PublicPort: 80 }], Labels: { secret: 'x' } },
            { Id: DB, Names: ['/db'], Image: 'postgres:17', State: 'exited', Status: 'Exited (0) 3 days ago', Mounts: [{ Source: '/srv/db' }] }
        ];

        assert.deepEqual(await read(), {
            containers: [
                { id: DB, name: 'db', state: 'exited', status: 'Exited (0) 3 days ago' },
                { id: WEB, name: 'web', state: 'running', status: 'Up 2 hours' }
            ]
        });
        // Stopped containers are asked for too, or there would be nothing to start
        assert.deepEqual(paths(), ['GET /containers/json?all=true']);
    });

    it('names a container by its own name, not by a link to it', async () => {
        containers = [
            { Id: DB, Names: ['/web/database', '/db'], State: 'running', Status: 'Up' },
            { Id: WEB, Names: [], State: 'created', Status: 'Created' },
            { Names: ['/no-id'], State: 'running', Status: 'Up' }
        ];

        assert.deepEqual((await read()).containers.map((container: any) => container.name), ['aaaaaaaaaaaa', 'db']);
    });

    it('marks the container the dashboard runs in', async () => {
        containers = [
            { Id: OWN, Names: ['/lab-dash'], State: 'running', Status: 'Up 5 minutes' },
            { Id: WEB, Names: ['/web'], State: 'running', Status: 'Up 2 hours' }
        ];

        assert.deepEqual((await read()).containers, [
            { id: OWN, name: 'lab-dash', state: 'running', status: 'Up 5 minutes', self: true },
            { id: WEB, name: 'web', state: 'running', status: 'Up 2 hours' }
        ]);
    });

    it('shows the list to administrators only, even when the widget is public', () => {
        const watch = (principal: Principal, itemId: string) => () => registry.resolveTopic('docker.containers', principal, itemId);

        assert.throws(watch(GUEST, 'docker-public'), /Admin access required/);
        assert.throws(watch(USER, 'docker-public'), /Admin access required/);
        assert.throws(watch(GUEST, 'docker'), /Item not found/);
        assert.throws(watch(USER, 'docker'), /Item not found/);
        // Other widget types cannot be used to reach Docker
        assert.throws(watch(ADMIN, 'public-radarr'), /Item not found/);
        assert.equal(fake.seen.length, 0);
    });

    it('polls the one daemon once for every Docker widget', () => {
        const first = registry.resolveTopic('docker.containers', ADMIN, 'docker');
        const second = registry.resolveTopic('docker.containers', ADMIN, 'docker-public');

        assert.equal(first.key, second.key);
        assert.equal(first.intervalMs, 10_000);
    });

    it('starts, stops and restarts a container for an administrator', async () => {
        assert.deepEqual(await callAs(ADMIN, 'docker.start', 'docker', { id: DB }), { success: true });
        await callAs(ADMIN, 'docker.stop', 'docker', { id: WEB });
        await callAs(ADMIN, 'docker.restart', 'docker-public', { id: WEB });

        // No timeout is sent along: each container keeps its own stop grace period
        assert.deepEqual(paths(), [
            `POST /containers/${DB}/start`,
            `POST /containers/${WEB}/stop`,
            `POST /containers/${WEB}/restart`
        ]);
    });

    it('shows watchers the new state right after an action', async () => {
        containers = [{ Id: WEB, Names: ['/web'], State: 'running', Status: 'Up 2 hours' }];
        answerAction = response => {
            containers = [{ Id: WEB, Names: ['/web'], State: 'exited', Status: 'Exited (0) 1 second ago' }];
            response.writeHead(204).end();
        };
        const { seen, subscriber } = recorder();
        const stop = hub.subscribe(registry.resolveTopic('docker.containers', ADMIN, 'docker'), subscriber);
        await until(() => seen.data.length === 1);

        await callAs(ADMIN, 'docker.stop', 'docker', { id: WEB });
        // The next poll is ten seconds away: only the refresh explains an update this soon
        await until(() => seen.data.length === 2);

        assert.deepEqual(seen.data.map(snapshot => snapshot.containers[0].state), ['running', 'exited']);
        stop();
    });

    it('treats a container that is already in the wanted state as done', async () => {
        answerAction = response => response.writeHead(304).end();

        assert.deepEqual(await callAs(ADMIN, 'docker.start', 'docker', { id: WEB }), { success: true });
    });

    it('says when the container no longer exists', async () => {
        answerAction = response => {
            response.writeHead(404, { 'content-type': 'application/json' });
            response.end(JSON.stringify({ message: `No such container: ${WEB}` }));
        };

        await assert.rejects(callAs(ADMIN, 'docker.stop', 'docker', { id: WEB }), {
            code: 'NOT_FOUND',
            message: 'Container not found. It may have been removed.'
        });
    });

    it('passes on why Docker could not do it', async () => {
        const fail = (status: number, message: string) => (response: http.ServerResponse) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify({ message }));
        };

        answerAction = fail(500, 'driver failed programming external connectivity: Bind for 0.0.0.0:80 failed: port is already allocated');
        await assert.rejects(callAs(ADMIN, 'docker.start', 'docker', { id: WEB }), /port is already allocated/);

        answerAction = fail(409, 'cannot restart container: container is marked for removal');
        await assert.rejects(callAs(ADMIN, 'docker.restart', 'docker', { id: WEB }), /marked for removal/);

        answerAction = fail(500, 'x'.repeat(5000));
        await assert.rejects(callAs(ADMIN, 'docker.start', 'docker', { id: WEB }), { message: 'x'.repeat(300) });

        answerAction = response => response.writeHead(502).end('<html>Bad Gateway</html>');
        await assert.rejects(callAs(ADMIN, 'docker.start', 'docker', { id: WEB }), { message: 'Docker answered with status 502' });
    });

    it('explains a socket proxy that does not allow the request', async () => {
        answerAction = response => response.writeHead(403, { 'content-type': 'text/html' }).end('<html>403 Forbidden</html>');

        await assert.rejects(callAs(ADMIN, 'docker.stop', 'docker', { id: WEB }), /socket proxy has to allow/);
    });

    it('refuses to stop the container the dashboard runs in', async () => {
        await assert.rejects(callAs(ADMIN, 'docker.stop', 'docker', { id: OWN }), /Lab Dash runs in this container/);
        assert.equal(fake.seen.length, 0);
    });

    it('restarts its own container without waiting to be gone', async () => {
        let pending: http.ServerResponse | undefined;
        // Docker answers a restart when it is over, and by then this server has been replaced
        answerAction = response => {
            pending = response;
        };

        const started = Date.now();
        assert.deepEqual(await callAs(ADMIN, 'docker.restart', 'docker', { id: OWN }), { success: true });

        assert.deepEqual(paths(), [`POST /containers/${OWN}/restart`]);
        assert.ok(Date.now() - started < 5000);
        pending?.writeHead(204).end();
    });

    it('still reports a restart of its own container that Docker refuses', async () => {
        answerAction = response => response.writeHead(404).end();

        await assert.rejects(callAs(ADMIN, 'docker.restart', 'docker', { id: OWN }), /Container not found/);
    });

    it('accepts nothing but a full container id', async () => {
        const invalid = [
            undefined,
            null,
            'web',
            {},
            { id: 5 },
            { id: '' },
            { id: 'web' },
            { id: WEB.slice(0, 12) },
            { id: WEB.toUpperCase() },
            { id: `${WEB}0` },
            { id: '../../images/json' },
            { id: `${WEB}/../${DB}` },
            { id: `${WEB}?t=0` },
            { id: [WEB] }
        ];

        for (const params of invalid) {
            for (const method of ['docker.start', 'docker.stop', 'docker.restart']) {
                await assert.rejects(callAs(ADMIN, method, 'docker', params), {
                    code: 'BAD_REQUEST',
                    message: 'Container id is required'
                });
            }
        }
        assert.equal(fake.seen.length, 0);
    });

    it('never lets guests or regular accounts control a container', async () => {
        for (const method of ['docker.start', 'docker.stop', 'docker.restart']) {
            await assert.rejects(callAs(GUEST, method, 'docker-public', { id: WEB }), /Admin access required/);
            await assert.rejects(callAs(USER, method, 'docker-public', { id: WEB }), /Admin access required/);
            await assert.rejects(callAs(GUEST, method, 'docker', { id: WEB }), /Item not found/);
            await assert.rejects(callAs(USER, method, 'docker', { id: WEB }), /Item not found/);
            await assert.rejects(callAs(ADMIN, method, 'public-radarr', { id: WEB }), /Item not found/);
        }
        assert.equal(fake.seen.length, 0);
    });

    it('says how to give it access when Docker is not reachable', async () => {
        process.env.DOCKER_HOST = 'unix:///nonexistent/docker.sock';
        await assert.rejects(read(), {
            code: 'UNAVAILABLE',
            message: 'Docker is not reachable at /nonexistent/docker.sock. ' +
                'Mount /var/run/docker.sock into the Lab Dash container or set DOCKER_HOST.'
        });

        process.env.DOCKER_HOST = 'tcp://127.0.0.1:1';
        await assert.rejects(read(), /Docker is not reachable at http:\/\/127\.0\.0\.1:1\. Mount/);
        await assert.rejects(callAs(ADMIN, 'docker.start', 'docker', { id: WEB }), /Docker is not reachable/);
    });

    it('stays quiet in the log while Docker is not reachable', async t => {
        process.env.DOCKER_HOST = 'unix:///nonexistent/docker.sock';
        const logged = [
            t.mock.method(console, 'error', () => undefined),
            t.mock.method(console, 'warn', () => undefined),
            t.mock.method(console, 'log', () => undefined)
        ];
        const fastHub = new PollerHub({ maxErrorBackoffMs: 5 });
        const source = registry.resolveTopic('docker.containers', ADMIN, 'docker');
        const { seen, subscriber } = recorder();
        let reads = 0;

        fastHub.subscribe({ ...source, intervalMs: 5, read: abort => (reads += 1, source.read(abort)) }, subscriber);
        await until(() => reads >= 4);
        fastHub.close();

        // The widget is told once; a dashboard without Docker would otherwise fill the log
        assert.equal(seen.errors.length, 1);
        assert.match(seen.errors[0], /Docker is not reachable/);
        assert.deepEqual(logged.map(log => log.mock.callCount()), [0, 0, 0]);
    });

    it('reports a DOCKER_HOST it cannot use', async () => {
        process.env.DOCKER_HOST = 'ssh://root@nas';

        await assert.rejects(read(), /DOCKER_HOST must look like/);
        await assert.rejects(callAs(ADMIN, 'docker.stop', 'docker', { id: WEB }), /DOCKER_HOST must look like/);
    });

    it('notices an address that is not a Docker daemon', async () => {
        containers = { message: 'hello from some other service' };
        await assert.rejects(read(), { message: 'The configured address did not answer like a Docker daemon' });

        containers = [];
        assert.deepEqual(await read(), { containers: [] });
    });

    it('talks to Docker over a unix socket', { skip: process.platform === 'win32' }, async () => {
        const socketPath = path.join(path.dirname(process.env.CONFIG_FILE!), 'docker.sock');
        const requests: string[] = [];
        const daemon = http.createServer((request, response) => {
            requests.push(`${request.method} ${request.url}`);
            if (request.method === 'GET') json(response, [{ Id: WEB, Names: ['/web'], State: 'running', Status: 'Up' }]);
            else response.writeHead(204).end();
        });
        await new Promise<void>(resolve => daemon.listen(socketPath, resolve));
        process.env.DOCKER_HOST = `unix://${socketPath}`;

        try {
            assert.deepEqual((await read()).containers, [{ id: WEB, name: 'web', state: 'running', status: 'Up' }]);
            await callAs(ADMIN, 'docker.restart', 'docker', { id: WEB });
        } finally {
            daemon.close();
        }

        assert.deepEqual(requests, ['GET /containers/json?all=true', `POST /containers/${WEB}/restart`]);
    });
});

describe('Docker in the dashboard', () => {
    it('is offered with the other integrations', () => {
        const all = createRegistry();

        assert.equal(all.resolveTopic('docker.containers', ADMIN, 'docker').key, 'docker.containers');
        assert.throws(() => all.resolveTopic('docker.containers', GUEST, 'docker-public'), /Admin access required/);
    });
});
