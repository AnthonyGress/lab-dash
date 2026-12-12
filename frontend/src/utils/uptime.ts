import { ServiceAlert, ServiceStatusName, UptimeRow } from '../types/uptime';

export const STATUS_COLORS: Record<ServiceStatusName, string> = {
    online: '#4caf50',
    pending: '#ffa726',
    offline: '#f44336'
};

export const STATUS_LABELS: Record<ServiceStatusName, string> = {
    online: 'Online',
    pending: 'Not responding',
    offline: 'Offline'
};

/** Result codes of a check, as the server sends them */
export const BEAT_STATUS: ServiceStatusName[] = ['offline', 'online', 'pending'];

/** A length of time in its two largest units: "45s", "4m 12s", "2h 5m", "3d 4h". */
export const formatDuration = (ms: number): string => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const units: Array<[string, number]> = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];
    const first = units.findIndex(([, size]) => seconds >= size);
    if (first === -1) return '0s';

    const parts: string[] = [];
    let rest = seconds;
    for (const [name, size] of units.slice(first, first + 2)) {
        const amount = Math.floor(rest / size);
        rest -= amount * size;
        if (amount > 0) parts.push(`${amount}${name}`);
    }
    return parts.join(' ');
};

/** "99.95%", "100%", or a dash while there is nothing to go by. */
export const formatUptime = (percent: number | null | undefined): string => {
    if (percent === null || percent === undefined) return '–';
    // 99.996 must not read as 100%: that would hide an outage
    const shown = percent >= 100 ? 100 : Math.min(Math.round(percent * 100) / 100, 99.99);
    return `${shown}%`;
};

export const formatLatency = (ms: number | null | undefined): string => (
    ms === null || ms === undefined ? '–' : `${ms} ms`
);

/** Until the owner chooses otherwise: check every 30 seconds, and twice more before calling a service down */
export const DEFAULT_MONITOR_INTERVAL = 30;
export const DEFAULT_MONITOR_RETRIES = 2;

const list = (alerts: ServiceAlert[]): string => alerts.map(alert => alert.label).join(', ');

/** One message for everything that changed at the same moment. */
export const describeAlerts = (alerts: ServiceAlert[]): string => {
    const down = alerts.filter(alert => alert.status === 'offline');
    const up = alerts.filter(alert => alert.status === 'online');

    if (alerts.length === 1) return `${alerts[0].label} is ${down.length ? 'down' : 'back up'}`;
    if (up.length === 0) return `${down.length} services are down: ${list(down)}`;
    if (down.length === 0) return `${up.length} services are back up: ${list(up)}`;
    return `Down: ${list(down)}. Back up: ${list(up)}`;
};

export type UptimeSort = 'dashboard' | 'name' | 'status' | 'uptime';

// Whatever needs attention is at the top
const STATUS_RANK: Record<ServiceStatusName, number> = { offline: 0, pending: 1, online: 2 };

/** The ways the Uptime widget can order its services. Without a comparator, the order of the dashboard stands. */
export const UPTIME_SORTS: Record<UptimeSort, { label: string; compare?: (a: UptimeRow, b: UptimeRow) => number }> = {
    dashboard: { label: 'Dashboard order' },
    name: {
        label: 'Name',
        compare: (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true })
    },
    status: {
        label: 'Status (down first)',
        compare: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]
    },
    uptime: {
        label: 'Uptime (lowest first)',
        compare: (a, b) => (a.uptime24h ?? Infinity) - (b.uptime24h ?? Infinity) || 0
    }
};

/**
 * The rows that are on the dashboard being viewed, in the chosen order. `order`
 * ranks the shortcuts of that dashboard. Rows that tie keep their place on the dashboard.
 * Saved settings are untrusted, so an unknown `sort` means the dashboard order.
 */
export const arrangeUptimeRows = (rows: UptimeRow[], order: Map<string, number>, sort: string | undefined): UptimeRow[] => {
    const placed = rows.flatMap(row => {
        const ranks = row.itemIds.flatMap(id => order.get(id) ?? []);
        return ranks.length > 0 ? [{ row, rank: Math.min(...ranks) }] : [];
    });
    placed.sort((a, b) => a.rank - b.rank);

    const arranged = placed.map(({ row }) => row);
    const compare = Object.prototype.hasOwnProperty.call(UPTIME_SORTS, sort ?? '') ? UPTIME_SORTS[sort as UptimeSort].compare : undefined;
    return compare ? arranged.sort(compare) : arranged;
};
