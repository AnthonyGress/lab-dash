import fs from 'fs';
import path from 'path';

import { getConfig, getConfigFile, onConfigChanged } from './config-store';
import { healthKey, HealthTarget, probe, ProbeResult } from './health';
import { listMonitoredItems, MonitoredItem } from '../utils/config-lookup';

/** `pending` is a service that stopped answering and is being checked again before it counts as down. */
export type MonitorStatus = 'online' | 'pending' | 'offline';

/** One check, as stored and sent: time, result (0 offline, 1 online, 2 pending), response time in ms. */
export type Beat = [at: number, result: 0 | 1 | 2, ms: number];

/** Checks counted in one hour or day: start of the period, how many answered, how many were made. */
type Bucket = [start: number, up: number, total: number];

export type MonitorSettings = { intervalMs: number; retries: number };

/** A confirmed change between online and offline. */
export type Transition = {
    id: string;
    key: string;
    status: 'online' | 'offline';
    /** When the change was confirmed */
    at: number;
    /** When the new state began: a service is down from its first unanswered check */
    startedAt: number;
    /** When the state that just ended began: for a recovery, when the service went down */
    previousSince: number;
    items: MonitoredItem[];
};

export type ServiceStatus = { status: MonitorStatus; since: number };

export type ServiceUptime = ServiceStatus & {
    /** Response time of the last check that was answered */
    latencyMs: number | null;
    /** Share of checks answered, 0 to 100; null before the first check */
    uptime24h: number | null;
    uptime30d: number | null;
    beats: Beat[];
};

export type OverviewRow = ServiceUptime & {
    id: string;
    /** Every shortcut behind this row that the audience may see, so a viewer can place the row on its own layout */
    itemIds: string[];
    label: string;
    icon?: string;
    notify: boolean;
};

export type Alert = { id: string; label: string; status: 'online' | 'offline'; at: number };

/** Admins see every service; everyone else only those a guest can see. */
export type Audience = 'admin' | 'public';

export type MonitorOptions = {
    probe?: (target: string, type: HealthTarget['type']) => Promise<ProbeResult>;
    now?: () => number;
    listItems?: () => MonitoredItem[];
    settings?: () => MonitorSettings;
    /** Where history is kept between restarts; `null` keeps it in memory only */
    stateFile?: (() => string) | null;
    retryMs?: number;
    maxInFlight?: number;
    saveEveryMs?: number;
};

type Entry = {
    key: string;
    target: HealthTarget;
    items: MonitoredItem[];
    /** undefined until the first check finished */
    status?: MonitorStatus;
    since: number;
    /** When the current run of failed checks began */
    failingSince?: number;
    failures: number;
    latencyMs: number | null;
    beats: Beat[];
    hours: Bucket[];
    days: Bucket[];
    checking?: Promise<void>;
    retryTimer?: ReturnType<typeof setTimeout>;
};

type SavedEntry = Pick<Entry, 'since' | 'latencyMs' | 'beats' | 'hours' | 'days'> & { status?: MonitorStatus };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BEATS_KEPT = 60;
const BEATS_IN_OVERVIEW = 30;
const HOURS_KEPT = 25;
const DAYS_KEPT = 31;
const ALERTS_KEPT = 20;
// Older changes are no longer news to someone opening the dashboard
const ALERT_MAX_AGE_MS = 2 * 60 * 1000;

export const DEFAULT_INTERVAL_SECONDS = 30;
export const DEFAULT_RETRIES = 2;

const clamp = (value: unknown, fallback: number, min: number, max: number): number => {
    const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.min(Math.max(number, min), max);
};

/** The owner's monitoring settings, within sane limits. */
export const readMonitorSettings = (): MonitorSettings => {
    const saved = getConfig().monitoring;
    return {
        intervalMs: clamp(saved?.intervalSeconds, DEFAULT_INTERVAL_SECONDS, 10, 3600) * 1000,
        retries: clamp(saved?.retries, DEFAULT_RETRIES, 0, 10)
    };
};

// Next to the config file, but not inside it: importing a config or restoring
// a backup replaces that file as a whole and would wipe the history
const defaultStateFile = (): string => path.join(path.dirname(getConfigFile()), 'monitor-state.json');

const count = (buckets: Bucket[], start: number, online: boolean, kept: number): void => {
    let bucket = buckets[buckets.length - 1];
    if (!bucket || bucket[0] !== start) {
        bucket = [start, 0, 0];
        buckets.push(bucket);
        if (buckets.length > kept) buckets.splice(0, buckets.length - kept);
    }
    if (online) bucket[1] += 1;
    bucket[2] += 1;
};

const uptime = (buckets: Bucket[], from: number): number | null => {
    let up = 0;
    let total = 0;
    for (const [start, answered, made] of buckets) {
        if (start <= from) continue;
        up += answered;
        total += made;
    }
    return total === 0 ? null : Math.round((up / total) * 10000) / 100;
};

/**
 * Checks every service that has a health check, all the time, whether or not anyone
 * is looking at the dashboard. It remembers what it saw, and tells its listeners
 * when a service goes down or comes back.
 */
export class UptimeMonitor {
    private readonly entries = new Map<string, Entry>();
    private readonly saved = new Map<string, SavedEntry>();
    private readonly changeListeners = new Set<(key: string) => void>();
    private readonly transitionListeners = new Set<(transition: Transition) => void>();
    private readonly transitions: Transition[] = [];
    private readonly waiting: Array<() => void> = [];
    private readonly probe: NonNullable<MonitorOptions['probe']>;
    private readonly now: () => number;
    private readonly listItems: () => MonitoredItem[];
    private readonly settings: () => MonitorSettings;
    private readonly stateFile: (() => string) | null;
    private readonly retryMs: number;
    private readonly maxInFlight: number;
    private readonly saveEveryMs: number;
    private inFlight = 0;
    private running = false;
    private loaded = false;
    private dirty = false;
    private roundTimer?: ReturnType<typeof setTimeout>;
    private roundIntervalMs?: number;
    private saveTimer?: ReturnType<typeof setTimeout>;
    private stopWatchingConfig?: () => void;

    constructor(options: MonitorOptions = {}) {
        this.probe = options.probe ?? ((target, type) => probe(target, type));
        this.now = options.now ?? Date.now;
        this.listItems = options.listItems ?? listMonitoredItems;
        this.settings = options.settings ?? readMonitorSettings;
        this.stateFile = options.stateFile === undefined ? defaultStateFile : options.stateFile;
        this.retryMs = options.retryMs ?? 10_000;
        this.maxInFlight = options.maxInFlight ?? 10;
        this.saveEveryMs = options.saveEveryMs ?? 60_000;
    }

    /** Begins checking, and keeps following the config from here on. */
    start(): void {
        if (this.running) return;
        this.running = true;

        this.reconcile();
        this.stopWatchingConfig = onConfigChanged(change => {
            if (change.scope === 'config') this.reconcile();
        });
        this.scheduleRound();
    }

    stop(): void {
        this.running = false;
        this.stopWatchingConfig?.();
        this.stopWatchingConfig = undefined;
        clearTimeout(this.roundTimer);
        clearTimeout(this.saveTimer);
        this.roundTimer = undefined;
        this.saveTimer = undefined;
        for (const entry of this.entries.values()) clearTimeout(entry.retryTimer);
        if (this.dirty) this.save();
    }

    /** Told after every check of a service, with the key of its target. */
    onChange(listener: (key: string) => void): () => void {
        this.changeListeners.add(listener);
        return () => {
            this.changeListeners.delete(listener);
        };
    }

    /** Told when a service is confirmed down, or answers again. */
    onTransition(listener: (transition: Transition) => void): () => void {
        this.transitionListeners.add(listener);
        return () => {
            this.transitionListeners.delete(listener);
        };
    }

    /** Brings the list of checked services in line with the saved dashboard. */
    reconcile(): void {
        this.load();

        const wanted = new Map<string, { target: HealthTarget; items: MonitoredItem[] }>();
        for (const item of this.listItems()) {
            const key = healthKey(item.target);
            const group = wanted.get(key) ?? { target: item.target, items: [] };
            group.items.push(item);
            wanted.set(key, group);
        }

        for (const [key, entry] of this.entries) {
            if (wanted.has(key)) continue;
            clearTimeout(entry.retryTimer);
            this.entries.delete(key);
            this.dirty = true;
        }

        for (const [key, { target, items }] of wanted) {
            const known = this.entries.get(key);
            if (known) {
                known.items = items;
                continue;
            }

            const saved = this.saved.get(key);
            this.saved.delete(key);
            const entry: Entry = {
                key,
                target,
                items,
                // A check that was being repeated when the server stopped starts over
                status: saved?.status === 'pending' ? 'online' : saved?.status,
                since: saved?.since ?? this.now(),
                failures: 0,
                latencyMs: saved?.latencyMs ?? null,
                beats: saved?.beats ?? [],
                hours: saved?.hours ?? [],
                days: saved?.days ?? []
            };
            this.entries.set(key, entry);
            void this.check(entry);
        }

        // Saving the dashboard must not keep pushing the next round back
        if (this.running && this.settings().intervalMs !== this.roundIntervalMs) this.scheduleRound();
    }

    /** Checks every service now. Resolves when each has answered or timed out. */
    async checkNow(): Promise<void> {
        await Promise.all([...this.entries.values()].map(entry => this.check(entry)));
    }

    /** Resolves once every service has been checked at least once. */
    async firstChecks(): Promise<void> {
        if (this.entries.size === 0) this.reconcile();
        await Promise.all([...this.entries.values()].map(entry => entry.status === undefined && this.check(entry)));
    }

    /** The state of a target once it has been checked at least once; undefined when it is not monitored. */
    async status(target: HealthTarget): Promise<ServiceStatus | undefined> {
        const entry = await this.checked(target);
        return entry && { status: entry.status!, since: entry.since };
    }

    async uptime(target: HealthTarget): Promise<ServiceUptime | undefined> {
        const entry = await this.checked(target);
        return entry && this.describe(entry, BEATS_KEPT);
    }

    /** Every monitored service the audience may see. The widget decides the order. */
    overview(audience: Audience): OverviewRow[] {
        const rows: OverviewRow[] = [];
        for (const entry of this.entries.values()) {
            const visible = entry.items.filter(item => audience === 'admin' || item.isPublic);
            if (visible.length === 0 || entry.status === undefined) continue;

            rows.push({
                id: visible[0].id,
                itemIds: visible.map(item => item.id),
                label: visible[0].label,
                icon: visible[0].icon,
                notify: visible.some(item => item.notify),
                ...this.describe(entry, BEATS_IN_OVERVIEW)
            });
        }
        return rows;
    }

    /** Recent changes of the services the owner asked to be told about. */
    alerts(audience: Audience): Alert[] {
        const oldest = this.now() - ALERT_MAX_AGE_MS;
        const alerts: Alert[] = [];

        for (const { id, status, at, items } of this.transitions) {
            if (at < oldest) continue;
            const item = items.find(candidate => candidate.notify && (audience === 'admin' || candidate.isPublic));
            if (item) alerts.push({ id, label: item.label, status, at });
        }
        return alerts;
    }

    get size(): number {
        return this.entries.size;
    }

    private describe(entry: Entry, beats: number): ServiceUptime {
        const now = this.now();
        return {
            status: entry.status!,
            since: entry.since,
            latencyMs: entry.latencyMs,
            uptime24h: uptime(entry.hours, now - DAY_MS),
            uptime30d: uptime(entry.days, now - 30 * DAY_MS),
            beats: entry.beats.slice(-beats)
        };
    }

    private async checked(target: HealthTarget): Promise<Entry | undefined> {
        const key = healthKey(target);
        // Saved a moment ago, or nothing has started the monitor (as in tests)
        if (!this.entries.has(key)) this.reconcile();

        const entry = this.entries.get(key);
        if (!entry) return undefined;
        if (entry.status === undefined) await this.check(entry);

        return entry.status === undefined ? undefined : entry;
    }

    private scheduleRound(): void {
        clearTimeout(this.roundTimer);
        this.roundIntervalMs = this.settings().intervalMs;
        this.roundTimer = setTimeout(() => {
            void this.checkNow();
            if (this.running) this.scheduleRound();
        }, this.roundIntervalMs);
        this.roundTimer.unref();
    }

    private check(entry: Entry): Promise<void> {
        if (entry.checking) return entry.checking;

        clearTimeout(entry.retryTimer);
        entry.retryTimer = undefined;
        entry.checking = this.limited(() => this.probe(entry.target.target, entry.target.type))
            .catch((): ProbeResult => ({ online: false, ms: 0 }))
            .then(result => {
                entry.checking = undefined;
                if (this.entries.get(entry.key) === entry) this.record(entry, result);
            });
        return entry.checking;
    }

    /** Runs at most `maxInFlight` checks at once, so a large dashboard is not probed in one burst. */
    private async limited<T>(task: () => Promise<T>): Promise<T> {
        if (this.inFlight >= this.maxInFlight) await new Promise<void>(resolve => this.waiting.push(resolve));
        else this.inFlight += 1;

        try {
            return await task();
        } finally {
            // The slot is handed straight to whoever waits next
            const next = this.waiting.shift();
            if (next) next();
            else this.inFlight -= 1;
        }
    }

    private record(entry: Entry, result: ProbeResult): void {
        const now = this.now();
        const confirmed = entry.status === 'pending' ? 'online' : entry.status;
        let status: MonitorStatus;

        if (result.online) {
            status = 'online';
            entry.failures = 0;
            entry.failingSince = undefined;
            entry.latencyMs = result.ms;
        } else {
            entry.failures += 1;
            entry.failingSince ??= now;
            // A service that was never seen online has nothing to be double-checked against
            const givenUp = confirmed !== 'online' || entry.failures > this.settings().retries;
            status = givenUp ? 'offline' : 'pending';
        }

        entry.beats.push([now, status === 'online' ? 1 : status === 'pending' ? 2 : 0, result.ms]);
        if (entry.beats.length > BEATS_KEPT) entry.beats.splice(0, entry.beats.length - BEATS_KEPT);
        count(entry.hours, Math.floor(now / HOUR_MS) * HOUR_MS, result.online, HOURS_KEPT);
        count(entry.days, Math.floor(now / DAY_MS) * DAY_MS, result.online, DAYS_KEPT);

        entry.status = status;
        this.dirty = true;

        let transition: Transition | undefined;
        if (status !== 'pending' && status !== confirmed) {
            const previousSince = entry.since;
            // Down since the first check that went unanswered, not since it was given up on
            entry.since = status === 'offline' ? entry.failingSince ?? now : now;

            // The very first result is where things stand, not a change
            if (confirmed !== undefined) {
                transition = {
                    id: `${now}:${entry.key}`,
                    key: entry.key,
                    status,
                    at: now,
                    startedAt: entry.since,
                    previousSince,
                    items: entry.items
                };
                this.transitions.push(transition);
                if (this.transitions.length > ALERTS_KEPT) this.transitions.shift();
            }
        }

        if (status === 'pending') {
            entry.retryTimer = setTimeout(() => void this.check(entry), this.retryMs);
            entry.retryTimer.unref();
        }

        if (transition) this.save();
        else this.saveLater();

        for (const listener of this.changeListeners) this.notify(() => listener(entry.key));
        if (transition) {
            for (const listener of this.transitionListeners) this.notify(() => listener(transition));
        }
    }

    // One listener failing must not stop the checks or the other listeners
    private notify(call: () => void): void {
        try {
            call();
        } catch (error) {
            console.error('Uptime monitor listener failed:', (error as Error)?.message ?? error);
        }
    }

    private load(): void {
        if (this.loaded) return;
        this.loaded = true;
        if (!this.stateFile) return;

        try {
            const stored = JSON.parse(fs.readFileSync(this.stateFile(), 'utf-8'));
            for (const [key, value] of Object.entries(stored?.monitors ?? {})) {
                const entry = value as Partial<SavedEntry>;
                if (!entry || typeof entry !== 'object') continue;

                this.saved.set(key, {
                    status: ['online', 'pending', 'offline'].includes(entry.status as string) ? entry.status : undefined,
                    since: typeof entry.since === 'number' ? entry.since : this.now(),
                    latencyMs: typeof entry.latencyMs === 'number' ? entry.latencyMs : null,
                    beats: Array.isArray(entry.beats) ? entry.beats.slice(-BEATS_KEPT) : [],
                    hours: Array.isArray(entry.hours) ? entry.hours.slice(-HOURS_KEPT) : [],
                    days: Array.isArray(entry.days) ? entry.days.slice(-DAYS_KEPT) : []
                });
            }
        } catch (error) {
            if ((error as { code?: string }).code !== 'ENOENT') {
                console.error('Could not read the uptime history:', (error as Error).message);
            }
        }
    }

    private saveLater(): void {
        if (this.saveTimer || !this.stateFile) return;
        this.saveTimer = setTimeout(() => {
            this.saveTimer = undefined;
            if (this.dirty) this.save();
        }, this.saveEveryMs);
        this.saveTimer.unref();
    }

    private save(): void {
        this.dirty = false;
        if (!this.stateFile) return;

        const monitors: Record<string, SavedEntry> = {};
        for (const { key, status, since, latencyMs, beats, hours, days } of this.entries.values()) {
            if (status !== undefined) monitors[key] = { status, since, latencyMs, beats, hours, days };
        }

        const file = this.stateFile();
        const temporaryFile = `${file}.${process.pid}.tmp`;
        try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(temporaryFile, JSON.stringify({ version: 1, monitors }), 'utf-8');
            fs.renameSync(temporaryFile, file);
        } catch (error) {
            fs.rmSync(temporaryFile, { force: true });
            console.error('Could not save the uptime history:', (error as Error).message);
        }
    }
}

/** The monitor of this server. Started from index.ts; tests build their own. */
export const monitor = new UptimeMonitor();

export const startMonitor = (): void => monitor.start();
