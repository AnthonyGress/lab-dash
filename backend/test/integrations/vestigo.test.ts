// Must stay first: it swaps in the test config before any app module loads

import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { createRegistry } from '../../src/realtime';
import { updateConfig } from '../../src/services/config-store';
import { encrypt } from '../../src/utils/crypto';
import { Fake, json, startFake } from '../helpers/fake-upstream';

const registry = createRegistry();
const signal = new AbortController().signal;
const read = (itemId: string): Promise<any> => registry.resolveTopic('vestigo.stats', undefined, itemId).read(signal);

const addItem = (id: string, config: Record<string, unknown>, extra: Record<string, unknown> = {}): void => {
    updateConfig(draft => {
        draft.layout.desktop.push({ id, label: id, type: 'vestigo-widget', config, ...extra });
    });
};

describe('Vestigo', () => {
    let fake: Fake;
    let answer: unknown;
    let status = 200;

    before(async () => {
        fake = await startFake((request, response) => {
            const code = request.headers.authorization === 'Bearer vg_right' ? status : 401;
            if (code === 200) json(response, answer);
            else response.writeHead(code).end();
        });
        const host = { host: '127.0.0.1', port: String(fake.port) };
        addItem('vestigo', { ...host, apiToken: encrypt('vg_right') });
        addItem('vestigo-wrong', { ...host, apiToken: encrypt('vg_wrong') });
        addItem('vestigo-no-token', host);
        addItem('vestigo-admin', host, { adminOnly: true });
        addItem('vestigo-down', { host: '127.0.0.1', port: '1' });
    });

    after(() => fake.server.close());

    it('reads the numbers with the saved token', async () => {
        fake.seen.length = 0;
        answer = { today_hours: 1, week_hours: 12.5, lifetime_hours: 1605, games: 230, sessions: 9, streak_days: 3, top_game_week: null, last_played: 'Portal 2' };

        assert.deepEqual(await read('vestigo'), {
            weekHours: 12.5, lifetimeHours: 1605, games: 230, streakDays: 3, lastPlayed: 'Portal 2'
        });
        assert.equal(fake.seen[0].url, '/api/v1/widget');
    });

    it('reads an empty library', async () => {
        answer = { week_hours: 0, lifetime_hours: 0, games: 0, streak_days: 0, last_played: null };
        assert.deepEqual(await read('vestigo'), { weekHours: 0, lifetimeHours: 0, games: 0, streakDays: 0, lastPlayed: null });
    });

    it('says what is wrong without naming the host', async () => {
        await assert.rejects(read('vestigo-wrong'), { message: 'Vestigo rejected the saved credentials' });
        await assert.rejects(read('vestigo-no-token'), { message: 'Vestigo rejected the saved credentials' });
        await assert.rejects(read('vestigo-down'), { message: 'Vestigo is unreachable' });

        for (const other of ['<html></html>', { hello: 'world' }, null]) {
            answer = other;
            await assert.rejects(read('vestigo'), { message: 'This address did not answer like a Vestigo server' });
        }
        status = 500;
        await assert.rejects(read('vestigo'), { message: 'Vestigo request failed' });
        status = 200;
    });

    it('keeps an admin-only widget from guests', () => {
        assert.throws(() => registry.resolveTopic('vestigo.stats', undefined, 'vestigo-admin'));
    });
});
