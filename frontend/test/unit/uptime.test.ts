import { describe, expect, it } from 'vitest';

import { ServiceAlert, UptimeRow } from '../../src/types/uptime';
import { arrangeUptimeRows, describeAlerts, formatDuration, formatLatency, formatUptime } from '../../src/utils/uptime';

const alert = (label: string, status: ServiceAlert['status']): ServiceAlert => ({ id: label, label, status, at: 0 });

describe('formatDuration', () => {
    it('shows the two largest units', () => {
        expect(formatDuration(0)).toBe('0s');
        expect(formatDuration(45_000)).toBe('45s');
        expect(formatDuration(252_000)).toBe('4m 12s');
        expect(formatDuration(2 * 3_600_000 + 5 * 60_000 + 12_000)).toBe('2h 5m');
        expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000)).toBe('3d 4h');
    });

    it('leaves out a unit that is zero, and never goes negative', () => {
        expect(formatDuration(3_600_000)).toBe('1h');
        expect(formatDuration(-5000)).toBe('0s');
    });
});

describe('formatUptime', () => {
    it('never rounds an outage away', () => {
        expect(formatUptime(100)).toBe('100%');
        expect(formatUptime(99.996)).toBe('99.99%');
        expect(formatUptime(99.5)).toBe('99.5%');
        expect(formatUptime(0)).toBe('0%');
    });

    it('shows a dash while there is nothing to go by', () => {
        expect(formatUptime(null)).toBe('–');
        expect(formatUptime(undefined)).toBe('–');
        expect(formatLatency(null)).toBe('–');
        expect(formatLatency(23)).toBe('23 ms');
    });
});

describe('describeAlerts', () => {
    it('names the one service that changed', () => {
        expect(describeAlerts([alert('Jellyfin', 'offline')])).toBe('Jellyfin is down');
        expect(describeAlerts([alert('Jellyfin', 'online')])).toBe('Jellyfin is back up');
    });

    it('sums up several in one message', () => {
        expect(describeAlerts([alert('Jellyfin', 'offline'), alert('Sonarr', 'offline')])).toBe('2 services are down: Jellyfin, Sonarr');
        expect(describeAlerts([alert('Jellyfin', 'online'), alert('Sonarr', 'online')])).toBe('2 services are back up: Jellyfin, Sonarr');
        expect(describeAlerts([alert('Jellyfin', 'online'), alert('Sonarr', 'offline')])).toBe('Down: Sonarr. Back up: Jellyfin');
    });
});

describe('arrangeUptimeRows', () => {
    const row = (id: string, extra: Partial<UptimeRow> = {}): UptimeRow => ({
        id, itemIds: [id], label: id, notify: false, status: 'online', since: 0,
        latencyMs: null, uptime24h: 100, uptime30d: 100, beats: [], ...extra
    });
    const order = (...ids: string[]) => new Map(ids.map((id, rank) => [id, rank]));
    const ids = (rows: UptimeRow[]) => rows.map(r => r.id);

    it('drops services that are not on the dashboard being viewed', () => {
        const rows = [row('a'), row('elsewhere'), row('b')];
        expect(ids(arrangeUptimeRows(rows, order('a', 'b'), 'dashboard'))).toEqual(['a', 'b']);
    });

    it('lists services in the order of the dashboard by default', () => {
        const rows = [row('a'), row('b'), row('c')];
        expect(ids(arrangeUptimeRows(rows, order('c', 'a', 'b'), undefined))).toEqual(['c', 'a', 'b']);
    });

    it('keeps a row when only its second shortcut is on the dashboard', () => {
        const rows = [row('a', { itemIds: ['a', 'a2'] }), row('b')];
        expect(ids(arrangeUptimeRows(rows, order('b', 'a2'), 'dashboard'))).toEqual(['b', 'a']);
    });

    it('places a row where its first shortcut sits', () => {
        const rows = [row('x', { itemIds: ['x1', 'x2'] }), row('y')];
        expect(ids(arrangeUptimeRows(rows, order('y', 'x2', 'x1'), 'dashboard'))).toEqual(['y', 'x']);
    });

    it('sorts by name, ignoring case and reading numbers as numbers', () => {
        const rows = [row('b', { label: 'beta' }), row('s10', { label: 'Server 10' }), row('s2', { label: 'server 2' }), row('a', { label: 'Alpha' })];
        expect(ids(arrangeUptimeRows(rows, order('b', 's10', 's2', 'a'), 'name'))).toEqual(['a', 'b', 's2', 's10']);
    });

    it('sorts down services first, then pending, and ties keep the dashboard order', () => {
        const rows = [row('up1'), row('pend', { status: 'pending' }), row('down1', { status: 'offline' }), row('up2'), row('down2', { status: 'offline' })];
        const result = arrangeUptimeRows(rows, order('up1', 'pend', 'down1', 'up2', 'down2'), 'status');
        expect(ids(result)).toEqual(['down1', 'down2', 'pend', 'up1', 'up2']);
    });

    it('sorts lowest uptime first, with services that have no checks yet last', () => {
        const rows = [row('full'), row('none', { uptime24h: null }), row('low', { uptime24h: 50 }), row('tie', { uptime24h: 100 })];
        expect(ids(arrangeUptimeRows(rows, order('full', 'none', 'low', 'tie'), 'uptime'))).toEqual(['low', 'full', 'tie', 'none']);
    });

    it('reverses an order, but keeps ties in dashboard order and services without checks last', () => {
        const rows = [row('full'), row('none', { uptime24h: null }), row('low', { uptime24h: 50 }), row('tie', { uptime24h: 100 })];
        expect(ids(arrangeUptimeRows(rows, order('full', 'none', 'low', 'tie'), 'uptime', 'desc'))).toEqual(['full', 'tie', 'low', 'none']);
        expect(ids(arrangeUptimeRows(rows, order('full', 'none', 'low', 'tie'), 'dashboard', 'desc'))).toEqual(['full', 'none', 'low', 'tie']);
    });

    it('falls back to the dashboard order for a sort it does not know', () => {
        const rows = [row('a'), row('b')];
        for (const sort of ['sideways', 'toString', '']) {
            expect(ids(arrangeUptimeRows(rows, order('b', 'a'), sort))).toEqual(['b', 'a']);
        }
    });
});
