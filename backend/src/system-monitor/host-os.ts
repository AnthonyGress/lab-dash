import fs from 'fs/promises';
import http from 'http';

export type HostOs = {
    distro: string;
    release: string;
    codename: string;
};

type HostOsSources = {
    /** The host's /etc/os-release, when the compose file mounts it */
    osReleaseFile?: string;
    /** Present in every Docker container */
    dockerEnvFile?: string;
    dockerSocket?: string;
};

const DEFAULT_SOURCES: Required<HostOsSources> = {
    osReleaseFile: '/host/etc/os-release',
    dockerEnvFile: '/.dockerenv',
    dockerSocket: '/var/run/docker.sock'
};

/** Splits an os-release file into distro, release and codename the way systeminformation does for the local one. */
export const parseOsRelease = (text: string): HostOs | null => {
    const fields: Record<string, string> = {};
    for (const line of text.split('\n')) {
        const match = /^\s*([A-Za-z0-9_]+)=(.*)$/.exec(line);
        if (match) fields[match[1].toUpperCase()] = match[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    }

    const distro = fields.NAME;
    if (!distro) return null;

    let release = fields.VERSION || '';
    let codename = fields.VERSION_CODENAME || '';
    // "Ubuntu 24.04.1 LTS" carries the point release that VERSION_ID leaves out
    if (fields.PRETTY_NAME?.startsWith(`${distro} `)) {
        release = fields.PRETTY_NAME.slice(distro.length).trim();
    }
    // "12 (bookworm)"
    const bracket = release.indexOf('(');
    if (bracket >= 0) {
        codename = release.slice(bracket).replace(/[()]/g, '').trim();
        release = release.slice(0, bracket).trim();
    }

    return { distro, release: release || fields.VERSION_ID || '', codename };
};

const readOsRelease = async (file: string): Promise<HostOs | null> => {
    try {
        return parseOsRelease(await fs.readFile(file, 'utf-8'));
    } catch {
        return null;
    }
};

const exists = (file: string): Promise<boolean> => fs.access(file).then(() => true, () => false);

/** Asks the Docker daemon which OS it runs on. It answers with one name, such as "Ubuntu 24.04.1 LTS". */
const askDocker = (socketPath: string): Promise<HostOs | null> => new Promise(resolve => {
    const request = http.get({ socketPath, path: '/info', timeout: 2000 }, response => {
        let body = '';
        response.setEncoding('utf-8');
        response.on('data', chunk => {
            body += chunk;
        });
        response.on('error', () => resolve(null));
        response.on('end', () => {
            try {
                const name = response.statusCode === 200 ? JSON.parse(body).OperatingSystem : null;
                resolve(typeof name === 'string' && name.trim() ? { distro: name.trim(), release: '', codename: '' } : null);
            } catch {
                resolve(null);
            }
        });
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(null));
});

/**
 * The OS of the machine a containerised Lab Dash runs on. Inside a container the
 * local os-release describes the image (Debian), not the host, so the host has to
 * be asked: through its os-release file when that is mounted, otherwise through the
 * Docker socket. Null when neither answers, and outside a container, where the
 * local reading is already the host's.
 */
export const getHostOs = async (sources: HostOsSources = {}): Promise<HostOs | null> => {
    const { osReleaseFile, dockerEnvFile, dockerSocket } = { ...DEFAULT_SOURCES, ...sources };

    const mounted = await readOsRelease(osReleaseFile);
    if (mounted) return mounted;

    // Outside a container the daemon may be a VM (Docker Desktop) or absent, and is not needed
    return await exists(dockerEnvFile) ? askDocker(dockerSocket) : null;
};
