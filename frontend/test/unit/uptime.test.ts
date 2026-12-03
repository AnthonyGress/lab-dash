import { describe, expect, it } from 'vitest';

import { ServiceAlert } from '../../src/types/uptime';
import { describeAlerts, formatDuration, formatLatency, formatUptime } from '../../src/utils/uptime';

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
