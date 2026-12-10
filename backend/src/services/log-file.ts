import fs from 'fs';
import path from 'path';
import { format } from 'util';

import { getConfigFile } from './config-store';

type ConsoleMethod = 'debug' | 'log' | 'info' | 'warn' | 'error';

const LEVELS: Record<ConsoleMethod, string> = {
    debug: 'DEBUG',
    log: 'INFO',
    info: 'INFO',
    warn: 'WARN',
    error: 'ERROR'
};

export const DEFAULT_LOG_MAX_SIZE_MB = 5;

/** A logs folder next to config.json, so it lives in the config volume and outlasts the container. */
export const getLogFile = (): string => path.join(path.dirname(getConfigFile()), 'logs', 'lab-dash.log');

/** Where the previous log goes once the current one is full. Only this one is kept. */
export const previousLogFile = (file: string): string => `${file}.1`;

export type LogFileOptions = {
    file: string;
    /** The log is moved to `<file>.1` when the next line would take it past this size */
    maxBytes: number;
};

type OpenLog = LogFileOptions & {
    fd: number;
    size: number;
    originals: Record<ConsoleMethod, (...args: unknown[]) => void>;
};

let active: OpenLog | undefined;

const openLog = (file: string): { fd: number; size: number } => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fd = fs.openSync(file, 'a');
    // A container that keeps restarting appends to the same file, so the size carries over
    return { fd, size: fs.fstatSync(fd).size };
};

/** Starts a new, empty log and keeps the full one as `<file>.1`, replacing the one before. */
const rotate = (log: OpenLog): void => {
    fs.closeSync(log.fd);
    log.fd = -1;
    try {
        fs.renameSync(log.file, previousLogFile(log.file));
    } catch (error) {
        // Deleted by hand while open: there is nothing to keep
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    Object.assign(log, openLog(log.file));
};

const write = (level: string, message: string): void => {
    const log = active;
    if (!log) return;

    const line = `${new Date().toISOString()} ${level.padEnd(5)} ${message}\n`;
    const bytes = Buffer.byteLength(line);

    // Synchronous, like console output to a file or pipe: a message logged right before
    // process.exit() (a missing SECRET, a crash) still reaches the file
    try {
        if (log.size > 0 && log.size + bytes > log.maxBytes) rotate(log);
        fs.writeSync(log.fd, line);
        log.size += bytes;
    } catch (error) {
        // A full disk or a folder turned read-only must never break logging to the console
        stopLogFile();
        log.originals.error(`Stopped writing ${log.file}, logging to the console only: ${(error as Error).message}`);
    }
};

const onCrash = (error: unknown, origin: string): void => {
    // Node prints the error to stderr itself, then exits: only the file needs a copy
    const kind = origin === 'unhandledRejection' ? 'Unhandled promise rejection' : 'Uncaught exception';
    write('ERROR', `${kind}: ${error instanceof Error && error.stack ? error.stack : format(error)}`);
};

/**
 * Copies everything logged through `console` to `file`, with the time and level, while
 * still printing it as before. Returns false, logging only to the console, when the
 * file cannot be opened.
 */
export const startLogFile = ({ file, maxBytes }: LogFileOptions): boolean => {
    if (active) return true;

    let opened: { fd: number; size: number };
    try {
        opened = openLog(file);
    } catch (error) {
        console.warn(`Not writing a log file: ${file} cannot be opened (${(error as Error).message})`);
        return false;
    }

    const originals = {} as OpenLog['originals'];
    for (const method of Object.keys(LEVELS) as ConsoleMethod[]) {
        originals[method] = console[method];
        console[method] = (...args: unknown[]) => {
            originals[method](...args);
            write(LEVELS[method], format(...args));
        };
    }

    active = { file, maxBytes, ...opened, originals };
    process.on('uncaughtExceptionMonitor', onCrash);

    // Marks each start, so restarts are easy to find in a log that spans many of them
    write('INFO', '----- Lab Dash starting -----');
    return true;
};

/** Puts `console` back and closes the file. */
export const stopLogFile = (): void => {
    const log = active;
    if (!log) return;
    active = undefined;

    Object.assign(console, log.originals);
    process.off('uncaughtExceptionMonitor', onCrash);
    if (log.fd < 0) return; // Closed by a rotation that then failed
    try {
        fs.closeSync(log.fd);
    } catch {
        // Nothing left to release
    }
};

/** LOG_MAX_SIZE_MB in bytes: the default when unset or invalid, 0 when file logging is turned off. */
export const logMaxBytesFromEnv = (value = process.env.LOG_MAX_SIZE_MB): number => {
    const megabytes = value?.trim() ? Number(value) : NaN;
    const size = Number.isFinite(megabytes) && megabytes >= 0 ? megabytes : DEFAULT_LOG_MAX_SIZE_MB;
    return Math.floor(size * 1024 * 1024);
};
