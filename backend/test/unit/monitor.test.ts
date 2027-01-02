// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { MonitorOptions, Transition, UptimeMonitor } from '../../src/services/monitor';
import { MonitoredItem } from '../../src/utils/config-lookup';

const item = (id: string, target: string, extra: Partial<MonitoredItem> = {}): MonitoredItem => ({
    id, label: id, target: { type: 'http', target }, notify: false, isPublic: true, ...extra
});

/** A monitor whose services, clock and answers the test controls. Retries only happen when a test asks for a check. */
const setup = (items: MonitoredItem[], options: Partial<MonitorOptions> = {}) => {
    const world = {
        items,
        now: 1_000_000_000_000,
        down: new Set<string>(),
        probes: [] as string[],
        transitions: [] as Transition[],
        changes: [] as string[]
    };
    const monitor = new UptimeMonitor({
        probe: async target => {
            world.probes.push(target);
            return { online: !world.down.has(target), ms: 12 };
        },
        now: () => world.now,
        listItems: () => world.items,
        settings: () => ({ intervalMs: 60_000, retries: 2 }),
        stateFile: null,
        retryMs: 60_000,
        ...options
    });
    monitor.onTransition(transition => world.transitions.push(transition));
    monitor.onChange(key => world.changes.push(key));

    /** One round of checks, a minute after the last. */
    const round = async (): Promise<void> => {
        world.now += 60_000;
        await monitor.checkNow();
    };

    return { world, monitor, round };
};

const A = { type: 'http' as const, target: 'http://a.test/' };

describe('uptime monitor', () => {
    it('checks a service again before calling it down, and reports the change once', async () => {
        const { world, monitor, round } = setup([item('a', A.target, { notify: true })]);

        monitor.reconcile();
        const first = await monitor.status(A);
        assert.equal(first?.status, 'online');
        // Where things stand at the start is not a change
        assert.equal(world.transitions.length, 0);

        world.down.add(A.target);
        await round();
        const failedAt = world.now;
        assert.equal((await monitor.status(A))?.status, 'pending');
        await round();
        assert.equal((await monitor.status(A))?.status, 'pending');
        assert.equal(world.transitions.length, 0);

        await round();
        const down = await monitor.status(A);
        // Down since the first check that went unanswered
        assert.deepEqual(down, { status: 'offline', since: failedAt });
        assert.equal(world.transitions.length, 1);
        assert.equal(world.transitions[0].status, 'offline');
        assert.equal(world.transitions[0].startedAt, failedAt);
        assert.equal(world.transitions[0].previousSince, first?.since);

        // Still down: nothing new to report
        await round();
        assert.equal(world.transitions.length, 1);
    });

    it('reports a recovery at the first check that is answered', async () => {
        const { world, monitor, round } = setup([item('a', A.target)]);
        monitor.reconcile();
        await monitor.firstChecks();

        world.down.add(A.target);
        await round();
        const failedAt = world.now;
        await round();
        await round();

        world.down.clear();
        await round();

        assert.deepEqual(await monitor.status(A), { status: 'online', since: world.now });
        assert.deepEqual(world.transitions.map(transition => transition.status), ['offline', 'online']);
        assert.equal(world.transitions[1].previousSince, failedAt);
    });

    it('does not report a blip that is over at the next check', async () => {
        const { world, monitor, round } = setup([item('a', A.target)]);
        monitor.reconcile();
        const first = await monitor.status(A);

        world.down.add(A.target);
        await round();
        world.down.clear();
        await round();

        assert.deepEqual(await monitor.status(A), first);
        assert.equal(world.transitions.length, 0);
    });

    it('checks a failing service again on its own, without waiting for the next round', async () => {
        const { world, monitor } = setup([item('a', A.target)], { retryMs: 5 });
        monitor.reconcile();
        await monitor.firstChecks();

        world.down.add(A.target);
        await monitor.checkNow();
        for (let waited = 0; world.transitions.length === 0 && waited < 400; waited++) await sleep(5);

        assert.equal(world.transitions[0]?.status, 'offline');
        assert.equal(world.probes.length, 4);
    });

    it('calls a service that never answered offline right away, without reporting a change', async () => {
        const { world, monitor } = setup([item('a', A.target)]);
        world.down.add(A.target);
        monitor.reconcile();

        assert.equal((await monitor.status(A))?.status, 'offline');
        assert.equal(world.transitions.length, 0);
    });

    it('checks a target once for every shortcut that points at it', async () => {
        const { world, monitor } = setup([
            item('hidden', A.target, { isPublic: false, label: 'Hidden', notify: true }),
            item('shown', A.target, { label: 'Shown' }),
            item('other', 'http://b.test/', { isPublic: false, label: 'Other' })
        ]);
        monitor.reconcile();
        await monitor.firstChecks();

        assert.deepEqual(world.probes.sort(), ['http://a.test/', 'http://b.test/']);
        assert.equal(monitor.size, 2);

        // Guests get the row under the name of the shortcut they can see, and no hidden services
        const guestRows = monitor.overview('public');
        assert.deepEqual(guestRows.map(row => [row.id, row.label, row.notify]), [['shown', 'Shown', false]]);
        assert.deepEqual(monitor.overview('admin').map(row => [row.label, row.notify]), [['Hidden', true], ['Other', false]]);

        // Ids of hidden shortcuts are not sent to guests
        assert.deepEqual(guestRows.map(row => row.itemIds), [['shown']]);
        assert.deepEqual(monitor.overview('admin').map(row => row.itemIds), [['hidden', 'shown'], ['other']]);
    });

    it('follows the dashboard: new services are checked, removed ones forgotten', async () => {
        const { world, monitor } = setup([item('a', A.target)]);
        monitor.reconcile();
        await monitor.firstChecks();

        world.items = [item('b', 'http://b.test/')];
        monitor.reconcile();
        await monitor.firstChecks();

        assert.deepEqual(monitor.overview('admin').map(row => row.id), ['b']);
        assert.equal(await monitor.status(A), undefined);
        // The service that stayed is not checked again just because the dashboard was saved
        monitor.reconcile();
        await monitor.firstChecks();
        assert.deepEqual(world.probes, ['http://a.test/', 'http://b.test/']);
    });

    it('keeps the recent checks and works out the uptime from them', async () => {
        const { world, monitor, round } = setup([item('a', A.target)]);
        monitor.reconcile();
        await monitor.firstChecks();

        world.down.add(A.target);
        await round();
        world.down.clear();
        await round();
        await round();

        const history = await monitor.uptime(A);
        assert.deepEqual(history?.beats.map(([, result]) => result), [1, 2, 1, 1]);
        assert.equal(history?.uptime24h, 75);
        assert.equal(history?.uptime30d, 75);
        assert.equal(history?.latencyMs, 12);

        for (let checks = 0; checks < 100; checks++) await round();
        assert.equal((await monitor.uptime(A))?.beats.length, 60);
        assert.equal(monitor.overview('admin')[0].beats.length, 30);
    });

    it('announces changes of followed services only, to those who can see them, and not for long', async () => {
        const { world, monitor, round } = setup([
            item('followed', A.target, { notify: true, isPublic: false, label: 'Followed' }),
            item('ignored', 'http://b.test/', { label: 'Ignored' })
        ]);
        monitor.reconcile();
        await monitor.firstChecks();

        world.down.add(A.target).add('http://b.test/');
        await round();
        await round();
        await round();

        assert.equal(world.transitions.length, 2);
        assert.deepEqual(monitor.alerts('admin').map(alert => [alert.label, alert.status]), [['Followed', 'offline']]);
        assert.deepEqual(monitor.alerts('public'), []);

        world.now += 3 * 60_000;
        assert.deepEqual(monitor.alerts('admin'), []);
    });

    it('remembers history and state across a restart, and reports what changed meanwhile', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-monitor-'));
        const stateFile = () => path.join(directory, 'monitor-state.json');
        try {
            const before = setup([item('a', A.target)], { stateFile });
            before.monitor.reconcile();
            await before.monitor.firstChecks();
            const online = await before.monitor.status(A);
            before.monitor.stop();

            const after = setup([item('a', A.target)], { stateFile });
            after.world.now = before.world.now + 60_000;
            after.world.down.add(A.target);
            after.monitor.reconcile();

            // It was online when the server stopped, so it is double-checked like any other failure
            assert.equal((await after.monitor.status(A))?.status, 'online');
            await after.monitor.checkNow();
            assert.equal((await after.monitor.status(A))?.status, 'pending');
            await after.round();
            await after.round();
            await after.round();

            assert.equal(after.world.transitions.length, 1);
            assert.equal(after.world.transitions[0].previousSince, online?.since);
            assert.equal((await after.monitor.uptime(A))?.beats.length, 5);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    it('survives a history file that cannot be read', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-monitor-'));
        const file = path.join(directory, 'monitor-state.json');
        fs.writeFileSync(file, '{ not json');
        try {
            const { monitor } = setup([item('a', A.target)], { stateFile: () => file });
            monitor.reconcile();
            assert.equal((await monitor.status(A))?.status, 'online');
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
