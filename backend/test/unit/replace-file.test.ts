import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import { replaceFile } from '../../src/utils/replace-file';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-replace-'));
const file = path.join(directory, 'data.json');

after(() => fs.rmSync(directory, { recursive: true, force: true }));
beforeEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
    fs.mkdirSync(directory);
});

describe('replaceFile', () => {
    it('creates the file, and its folder, or replaces what was there', () => {
        const nested = path.join(directory, 'new', 'data.json');
        replaceFile(nested, 'first');
        replaceFile(nested, 'second');

        assert.equal(fs.readFileSync(nested, 'utf-8'), 'second');
        assert.deepEqual(fs.readdirSync(path.dirname(nested)), ['data.json']);
    });

    it('keeps a file private that its owner made private', () => {
        fs.writeFileSync(file, 'old');
        fs.chmodSync(file, 0o600);

        replaceFile(file, 'new');

        assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    });

    it('throws when the file cannot be saved, and leaves nothing behind', () => {
        // A folder with something in it cannot be replaced by a file
        fs.mkdirSync(file);
        fs.writeFileSync(path.join(file, 'inside'), 'x');

        assert.throws(() => replaceFile(file, 'new'));
        assert.deepEqual(fs.readdirSync(directory), ['data.json']);
    });
});
