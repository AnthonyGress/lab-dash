import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { getHostOs, parseOsRelease } from '../../src/system-monitor/host-os';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-os-'));
const MISSING = path.join(directory, 'missing');
const DOCKER_ENV = path.join(directory, '.dockerenv');
fs.writeFileSync(DOCKER_ENV, '');

const UBUNTU = [
    'PRETTY_NAME="Ubuntu 24.04.1 LTS"',
    'NAME="Ubuntu"',
    'VERSION_ID="24.04"',
    'VERSION="24.04.1 LTS (Noble Numbat)"',
    'VERSION_CODENAME=noble',
    'ID=ubuntu',
    'HOME_URL="https://www.ubuntu.com/"'
].join('\n');

const servers: http.Server[] = [];
let socketCount = 0;

/** A stand-in for the Docker daemon on a unix socket. Resolves with the path of the socket. */
const fakeDocker = (status: number, body: string): Promise<string> => new Promise(resolve => {
    const socket = path.join(directory, `docker-${socketCount++}.sock`);
    const server = http.createServer((request, response) => {
        response.statusCode = request.url === '/info' ? status : 404;
        response.end(body);
    });
    servers.push(server);
    server.listen(socket, () => resolve(socket));
});

/** Writes an os-release file and returns its path. */
const osRelease = (content: string): string => {
    const file = path.join(directory, `os-release-${socketCount++}`);
    fs.writeFileSync(file, content);
    return file;
};

after(() => {
    for (const server of servers) server.close();
    fs.rmSync(directory, { recursive: true, force: true });
});

describe('parsing an os-release file', () => {
    it('splits distro, release and codename', () => {
        assert.deepEqual(parseOsRelease(UBUNTU), { distro: 'Ubuntu', release: '24.04.1 LTS', codename: 'noble' });
        assert.deepEqual(
            parseOsRelease('PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nVERSION="12 (bookworm)"\n'),
            { distro: 'Debian GNU/Linux', release: '12', codename: 'bookworm' }
        );
    });

    it('copes with single quotes, no quotes and a distro without versions', () => {
        assert.deepEqual(parseOsRelease('NAME=\'Unraid OS\'\nVERSION_ID=7.0.1'), { distro: 'Unraid OS', release: '7.0.1', codename: '' });
        assert.deepEqual(parseOsRelease('NAME="Arch Linux"\nPRETTY_NAME="Arch Linux"\nBUILD_ID=rolling'), { distro: 'Arch Linux', release: '', codename: '' });
    });

    it('gives nothing for a file without a name', () => {
        assert.equal(parseOsRelease(''), null);
        assert.equal(parseOsRelease('# just a comment\nVERSION_ID=1'), null);
    });
});

describe('finding the OS of the host from inside a container', () => {
    it('reads the mounted os-release of the host without asking Docker', async () => {
        const dockerSocket = await fakeDocker(200, JSON.stringify({ OperatingSystem: 'Something Else' }));

        assert.deepEqual(
            await getHostOs({ osReleaseFile: osRelease(UBUNTU), dockerEnvFile: DOCKER_ENV, dockerSocket }),
            { distro: 'Ubuntu', release: '24.04.1 LTS', codename: 'noble' }
        );
    });

    it('asks the Docker daemon when the os-release of the host is not mounted', async () => {
        const dockerSocket = await fakeDocker(200, JSON.stringify({ OperatingSystem: 'Ubuntu 24.04.1 LTS', OSType: 'linux' }));

        assert.deepEqual(
            await getHostOs({ osReleaseFile: MISSING, dockerEnvFile: DOCKER_ENV, dockerSocket }),
            { distro: 'Ubuntu 24.04.1 LTS', release: '', codename: '' }
        );
        // A folder at the mount point (the source did not exist on the host) and an empty file count as not mounted
        for (const osReleaseFile of [directory, osRelease('')]) {
            assert.equal((await getHostOs({ osReleaseFile, dockerEnvFile: DOCKER_ENV, dockerSocket }))?.distro, 'Ubuntu 24.04.1 LTS');
        }
    });

    it('leaves Docker alone outside a container, where the local OS is the host', async () => {
        const dockerSocket = await fakeDocker(200, JSON.stringify({ OperatingSystem: 'Docker Desktop' }));

        assert.equal(await getHostOs({ osReleaseFile: MISSING, dockerEnvFile: MISSING, dockerSocket }), null);
    });

    it('gives nothing when Docker is not reachable or does not answer with a name', async () => {
        const sockets = [
            MISSING,
            await fakeDocker(500, JSON.stringify({ message: 'boom' })),
            await fakeDocker(200, 'not json'),
            await fakeDocker(200, JSON.stringify({ OperatingSystem: '' })),
            await fakeDocker(200, JSON.stringify({ OSType: 'linux' }))
        ];

        for (const dockerSocket of sockets) {
            assert.equal(await getHostOs({ osReleaseFile: MISSING, dockerEnvFile: DOCKER_ENV, dockerSocket }), null, dockerSocket);
        }
    });
});
