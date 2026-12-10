// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, TestContext } from 'node:test';

import { getConfigFile } from '../../src/services/config-store';
import {
    DEFAULT_LOG_MAX_SIZE_MB,
    getLogFile,
    logMaxBytesFromEnv,
    previousLogFile,
    startLogFile,
    stopLogFile
} from '../../src/services/log-file';

const realConsole = { log: console.log, warn: console.warn, error: console.error };

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-logs-'));
process.on('exit', () => fs.rmSync(directory, { recursive: true, force: true }));

let count = 0;
/** A log file path of its own for each test, in a folder that does not exist yet. */
const newLogFile = (): string => path.join(directory, `run-${++count}`, 'logs', 'lab-dash.log');

const lines = (file: string): string[] => fs.readFileSync(file, 'utf-8').split('\n').filter(Boolean);

/**
 * Starts the log file over silenced console methods, so the test output stays clean,
 * and stops it again when the test ends, before the console is restored.
 */
const startQuietly = (t: TestContext, file: string, maxBytes = 1024 * 1024) => {
    const printed = {
        log: t.mock.method(console, 'log', () => undefined),
        warn: t.mock.method(console, 'warn', () => undefined),
        error: t.mock.method(console, 'error', () => undefined)
    };
    const started = startLogFile({ file, maxBytes });
    t.after(stopLogFile);
    return { started, printed };
};

describe('log file', () => {
    it('is kept in a logs folder next to config.json', () => {
        assert.equal(getLogFile(), path.join(path.dirname(getConfigFile()), 'logs', 'lab-dash.log'));
    });

    it('copies console output to the file with the time and level, and still prints it', (t) => {
        const file = newLogFile();
        const { started, printed } = startQuietly(t, file);
        assert.equal(started, true);

        console.log('Server running on port %d', 2022);
        console.warn('careful');
        console.error('Failed:', new Error('boom'));

        assert.deepEqual(printed.log.mock.calls[0].arguments, ['Server running on port %d', 2022]);
        assert.equal(printed.error.mock.callCount(), 1);

        const written = fs.readFileSync(file, 'utf-8');
        assert.match(written, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z INFO {2}----- Lab Dash starting -----$/m);
        assert.match(written, /Z INFO {2}Server running on port 2022$/m);
        assert.match(written, /Z WARN {2}careful$/m);
        // Formatted like the console: an Error comes with its stack
        assert.match(written, /Z ERROR Failed: Error: boom\n\s+at /);
    });

    it('appends to the log of earlier runs', (t) => {
        const file = newLogFile();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'from the last run\n');

        startQuietly(t, file);
        console.log('this run');

        const written = lines(file);
        assert.equal(written[0], 'from the last run');
        assert.match(written.at(-1)!, /this run$/);
    });

    it('moves a full log to .1 and starts a new one, keeping only one previous log', (t) => {
        const file = newLogFile();
        const maxBytes = 2000;
        startQuietly(t, file, maxBytes);

        for (let i = 0; i < 100; i++) console.log(`message ${i}`);

        assert.ok(fs.statSync(file).size <= maxBytes);
        assert.ok(fs.statSync(previousLogFile(file)).size <= maxBytes);
        assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ['lab-dash.log', 'lab-dash.log.1']);

        // The newest lines are in the current file, the ones right before them in .1
        assert.match(lines(file).at(-1)!, /message 99$/);
        const previous = lines(previousLogFile(file));
        const firstCurrent = Number(/message (\d+)$/.exec(lines(file)[0])![1]);
        assert.match(previous.at(-1)!, new RegExp(`message ${firstCurrent - 1}$`));
    });

    it('counts the size the log already had, so a container that keeps restarting still rotates', (t) => {
        const file = newLogFile();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, 'x'.repeat(990) + '\n');

        startQuietly(t, file, 1000);

        assert.equal(fs.readFileSync(previousLogFile(file), 'utf-8'), 'x'.repeat(990) + '\n');
        assert.match(lines(file)[0], /Lab Dash starting/);
    });

    it('writes a line larger than the limit whole, in a log of its own', (t) => {
        const file = newLogFile();
        startQuietly(t, file, 100);

        console.log('y'.repeat(500));

        assert.equal(lines(file).length, 1);
        assert.match(lines(file)[0], /y{500}$/);
    });

    it('adds the stack of an uncaught exception', (t) => {
        const file = newLogFile();
        startQuietly(t, file);

        (process.emit as (event: string, ...args: unknown[]) => boolean)(
            'uncaughtExceptionMonitor', new Error('crashed'), 'uncaughtException'
        );
        (process.emit as (event: string, ...args: unknown[]) => boolean)(
            'uncaughtExceptionMonitor', 'just a string', 'unhandledRejection'
        );

        const written = fs.readFileSync(file, 'utf-8');
        assert.match(written, /Z ERROR Uncaught exception: Error: crashed\n\s+at /);
        assert.match(written, /Z ERROR Unhandled promise rejection: just a string$/m);
    });

    it('puts the console back when stopped', (t) => {
        const file = newLogFile();
        const listeners = process.listenerCount('uncaughtExceptionMonitor');
        const { printed } = startQuietly(t, file);
        assert.equal(process.listenerCount('uncaughtExceptionMonitor'), listeners + 1);
        assert.notEqual(console.log, printed.log as unknown);

        stopLogFile();
        console.log('after stop');

        assert.equal(console.log, printed.log as unknown);
        assert.doesNotMatch(fs.readFileSync(file, 'utf-8'), /after stop/);
        assert.equal(process.listenerCount('uncaughtExceptionMonitor'), listeners);
    });

    it('logs only to the console when the folder cannot be created', (t) => {
        const blocker = path.join(directory, `not-a-folder-${++count}`);
        fs.writeFileSync(blocker, '');

        const { started, printed } = startQuietly(t, path.join(blocker, 'logs', 'lab-dash.log'));

        assert.equal(started, false);
        assert.equal(console.log, printed.log as unknown);
        assert.match(String(printed.warn.mock.calls[0].arguments[0]), /Not writing a log file/);
    });

    it('stops writing, and keeps printing, when the file cannot be written any more', (t) => {
        const file = newLogFile();
        const { printed } = startQuietly(t, file, 300);

        // The folder is replaced by a plain file, so the next rotation cannot reopen the log
        fs.rmSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(path.dirname(file), '');

        assert.doesNotThrow(() => {
            for (let i = 0; i < 20; i++) console.log(`message ${i}`);
        });

        assert.equal(console.log, printed.log as unknown);
        assert.equal(printed.log.mock.callCount(), 20);
        assert.ok(printed.error.mock.calls.some(call => /Stopped writing .*lab-dash\.log/.test(String(call.arguments[0]))));
    });

    // Runs last: every test above stops the log before its console mocks are undone
    it('leaves the real console in place for the tests that follow', () => {
        assert.deepEqual({ log: console.log, warn: console.warn, error: console.error }, realConsole);
    });
});

describe('LOG_MAX_SIZE_MB', () => {
    const MB = 1024 * 1024;

    it('defaults when unset, empty or not a size', () => {
        for (const value of [undefined, '', '  ', 'big', '-1']) {
            assert.equal(logMaxBytesFromEnv(value), DEFAULT_LOG_MAX_SIZE_MB * MB, String(value));
        }
    });

    it('accepts whole and fractional megabytes, and 0 to turn the file off', () => {
        assert.equal(logMaxBytesFromEnv('20'), 20 * MB);
        assert.equal(logMaxBytesFromEnv('0.5'), MB / 2);
        assert.equal(logMaxBytesFromEnv('0'), 0);
    });
});
