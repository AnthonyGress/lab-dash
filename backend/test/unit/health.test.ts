// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { getConfig, updateConfig } from '../../src/services/config-store';
import { probe } from '../../src/services/health';
import { listMonitoredItems } from '../../src/utils/config-lookup';

describe('an HTTP health check', () => {
    let server: http.Server;
    let origin: string;
    let open = 0;

    before(async () => {
        server = http.createServer((request, response) => {
            if (request.url === '/moved') {
                response.writeHead(302, { location: '/ok' });
                response.end('moved');
            } else if (request.url === '/broken') {
                response.writeHead(500);
                response.end('broken');
            } else if (request.url === '/endless') {
                // Answers, but its body never ends
                response.writeHead(200, { 'content-type': 'text/html' });
                response.write('x'.repeat(1000));
            } else {
                response.end('ok');
            }
        });
        // Only the client may close a connection while a test runs
        server.keepAliveTimeout = 60_000;
        server.on('connection', socket => {
            open += 1;
            socket.on('close', () => {
                open -= 1;
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    after(() => {
        server.closeAllConnections();
        server.close();
    });

    it('tells online from offline by the status, following redirects', async () => {
        assert.equal((await probe(`${origin}/ok`)).online, true);
        assert.equal((await probe(`${origin}/moved`)).online, true);
        assert.equal((await probe(`${origin}/broken`)).online, false);
    });

    it('goes by the status alone, without waiting for the body', async () => {
        const result = await Promise.race([probe(`${origin}/endless`), sleep(2000, 'still waiting', { ref: false })]);

        assert.notEqual(result, 'still waiting');
        assert.equal((result as { online: boolean }).online, true);
    });

    // A connection kept for the next check also keeps the responses of the checks before it in memory
    it('leaves no connection open behind it', async () => {
        for (const path of ['/ok', '/moved', '/broken']) await probe(origin + path);
        for (let i = 0; i < 50 && open > 0; i++) await sleep(20);

        assert.equal(open, 0);
    });
});

describe('the list of monitored items', () => {
    const shortcut = (id: string, config: object) => ({ id, label: id, type: 'app-shortcut', url: `http://${id}.test/`, config });
    const group = (id: string, items: object[]) => ({ id, label: '', type: 'group-widget', config: { items } });

    const monitoredWith = (desktop: object[], mobile: object[]): string[] => {
        const { layout } = getConfig();
        updateConfig(config => {
            config.layout = { desktop, mobile } as typeof config.layout;
        });
        try {
            return listMonitoredItems().map(item => item.id);
        } finally {
            updateConfig(config => {
                config.layout = layout;
            });
        }
    };

    it('leaves out a shortcut turned off on desktop whose mobile copy is still on', () => {
        assert.deepEqual(monitoredWith(
            [shortcut('a', { healthCheckType: 'none' }), shortcut('b', {})],
            [shortcut('a', {}), shortcut('b', {})]
        ), ['b']);
    });

    it('does the same for a shortcut inside a group', () => {
        const child = { id: 'child', name: 'Child', url: 'http://child.test/' };

        assert.deepEqual(monitoredWith([group('g', [{ ...child, healthCheckType: 'none' }])], [group('g', [child])]), []);
        assert.deepEqual(monitoredWith([group('g', [child])], [group('g', [child])]), ['child']);
    });
});
