/** `pending` is a service that stopped answering and is being checked again before it counts as down. */
export type ServiceStatusName = 'online' | 'pending' | 'offline';

/** One check: time, result (0 offline, 1 online, 2 pending), response time in ms. */
export type Beat = [at: number, result: 0 | 1 | 2, ms: number];

/** What the `service.health` stream carries: it only changes when the service does. */
export type ServiceStatus = {
    status: ServiceStatusName;
    /** When the service entered this state */
    since: number;
};

/** What the `service.uptime` stream carries. */
export type ServiceUptime = ServiceStatus & {
    latencyMs: number | null;
    /** Share of checks answered, 0 to 100; null before there are any */
    uptime24h: number | null;
    uptime30d: number | null;
    beats: Beat[];
};

/** One service in the `uptime.overview` stream. */
export type UptimeRow = ServiceUptime & {
    id: string;
    /** The shortcuts behind this row that the viewer may see */
    itemIds: string[];
    label: string;
    icon?: string;
    notify: boolean;
};

/** A service that just went down or came back, from the `service.alerts` stream. */
export type ServiceAlert = {
    id: string;
    label: string;
    status: 'online' | 'offline';
    at: number;
};
