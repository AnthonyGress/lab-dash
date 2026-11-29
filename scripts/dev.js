// Starts the backend and the frontend for local development.
// The backend takes the first free port from DEFAULT_BACKEND_PORT up (or from PORT, when set),
// and the frontend is told which one it got through VITE_BACKEND_PORT.
const net = require('net');
const path = require('path');

const concurrently = require('concurrently');

// Not 5000: macOS keeps that one for the AirPlay Receiver
const DEFAULT_BACKEND_PORT = 2023;
const PORTS_TO_TRY = 20;

const root = path.resolve(__dirname, '..');

/** Free means the backend's own bind, every interface, would succeed. */
const isFree = (port) => new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '0.0.0.0', () => probe.close(() => resolve(true)));
});

const findFreePort = async (first) => {
    for (let port = first; port < first + PORTS_TO_TRY; port++) {
        if (await isFree(port)) return port;
    }
    throw new Error(`No free port between ${first} and ${first + PORTS_TO_TRY - 1}`);
};

const main = async () => {
    const preferred = Number(process.env.PORT) || DEFAULT_BACKEND_PORT;
    const port = await findFreePort(preferred);
    if (port !== preferred) {
        console.log(`Port ${preferred} is in use, the backend will run on ${port}`);
    }

    const { result } = concurrently(
        [
            { name: 'backend', command: 'npm run dev', cwd: path.join(root, 'backend'), env: { PORT: String(port) }, prefixColor: 'blue' },
            { name: 'frontend', command: 'npm run dev', cwd: path.join(root, 'frontend'), env: { VITE_BACKEND_PORT: String(port) }, prefixColor: 'green' }
        ],
        { killOthersOn: ['failure'] }
    );
    await result;
};

main().catch((error) => {
    // concurrently rejects with the list of closed commands, and has already logged each exit
    if (error instanceof Error) console.error(error.message);
    process.exit(1);
});
