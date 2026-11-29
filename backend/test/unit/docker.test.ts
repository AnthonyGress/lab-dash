// Must stay first: it swaps in the test config before any app module loads
import '../helpers/fixture-config';

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectOwnContainerId, findOwnContainerId, parseDockerHost } from '../../src/services/docker';

const ID = 'a1b2c3d4e5f6'.repeat(5) + 'a1b2';

describe('DOCKER_HOST', () => {
    it('uses the standard socket when nothing is set', () => {
        for (const value of [undefined, '', '   ']) {
            assert.deepEqual(parseDockerHost(value), { socketPath: '/var/run/docker.sock' });
        }
    });

    it('accepts another socket path', () => {
        assert.deepEqual(
            parseDockerHost('unix:///run/user/1000/docker.sock'),
            { socketPath: '/run/user/1000/docker.sock' }
        );
    });

    it('accepts a host, with 2375 as the port when none is given', () => {
        assert.deepEqual(parseDockerHost('tcp://socket-proxy:2375'), { baseURL: 'http://socket-proxy:2375' });
        assert.deepEqual(parseDockerHost(' tcp://10.0.0.5 '), { baseURL: 'http://10.0.0.5:2375' });
        assert.deepEqual(parseDockerHost('tcp://proxy:80/'), { baseURL: 'http://proxy:80' });
        assert.deepEqual(parseDockerHost('tcp://[::1]:2376'), { baseURL: 'http://[::1]:2376' });
    });

    it('refuses anything else, and says what it accepts', () => {
        const refused = [
            'ssh://user@host',
            'npipe:////./pipe/docker_engine',
            'fd://',
            'http://host:2375',
            'https://host:2376',
            '/var/run/docker.sock',
            'unix://',
            'unix:///',
            'unix://relative/docker.sock',
            'tcp://',
            'tcp://:2375',
            'tcp://user:pass@host:2375',
            'tcp://host:2375/v1.41',
            'tcp://host:2375?x=1',
            'tcp://host:2375#x',
            'tcp://host:0',
            'tcp://host:65536',
            'tcp://host:port'
        ];

        for (const value of refused) {
            assert.throws(
                () => parseDockerHost(value),
                { message: 'DOCKER_HOST must look like unix:///var/run/docker.sock or tcp://host:2375' },
                value
            );
        }
    });
});

describe('own container', () => {
    const mount = (source: string, target: string): string => (
        `1528 1520 8:1 ${source} ${target} rw,relatime - ext4 /dev/sda1 rw`
    );

    it('is read from the files Docker mounts into the container', () => {
        const mountinfo = [
            '1520 1400 0:60 / / rw,relatime master:400 - overlay overlay rw,lowerdir=/var/lib/docker/overlay2/l/ABC',
            mount(`/var/lib/docker/containers/${ID}/resolv.conf`, '/etc/resolv.conf'),
            mount(`/var/lib/docker/containers/${ID}/hostname`, '/etc/hostname'),
            mount('/docker/lab-dash/config', '/config')
        ].join('\n');

        // The hostname says nothing here: it was overridden, or the container uses the host network
        assert.equal(findOwnContainerId(mountinfo, 'nas'), ID);
    });

    it('is found under a moved or rootless Docker data directory', () => {
        assert.equal(findOwnContainerId(mount(`/mnt/data/docker/containers/${ID}/hosts`, '/etc/hosts'), 'nas'), ID);
        assert.equal(
            findOwnContainerId(mount(`/home/me/.local/share/docker/containers/${ID}/hostname`, '/etc/hostname'), 'nas'),
            ID
        );
    });

    it('falls back to a hostname that looks like a short container id', () => {
        assert.equal(findOwnContainerId('', 'a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
    });

    it('is unknown outside Docker', () => {
        const kubelet = mount('/var/lib/kubelet/pods/0f7c/etc-hosts', '/etc/hosts');

        assert.equal(findOwnContainerId(kubelet, 'lab-dash-6d5f7c9b8-x2x4q'), undefined);
        assert.equal(findOwnContainerId('', 'nas'), undefined);
        // Another container's files mounted as a volume are not this container
        assert.equal(findOwnContainerId(mount(`/var/lib/docker/containers/${ID}/logs`, '/logs'), 'nas'), undefined);
    });

    it('can be asked on any machine without failing', () => {
        const id = detectOwnContainerId();

        assert.ok(id === undefined || /^[0-9a-f]{12,64}$/.test(id));
        assert.equal(detectOwnContainerId(), id);
    });
});
