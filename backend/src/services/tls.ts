import http from 'http';
import https from 'https';

const rejectUnauthorized = process.env.VERIFY_CERTIFICATES === 'true';

/**
 * Agent for every HTTPS request to a service on the dashboard. Self-signed
 * certificates are accepted unless VERIFY_CERTIFICATES is `true`: these services
 * usually sit on the local network, where few have a certificate a public
 * authority signed. A private authority can be trusted with NODE_EXTRA_CA_CERTS.
 */
export const upstreamAgent = new https.Agent({
    rejectUnauthorized,
    keepAlive: true
});

/**
 * Agents for health checks, which open a connection per check and close it again.
 * On a connection that is kept open, axios holds on to the last request that was
 * redirected, and through it to every one before it with its whole response. Checks
 * run around the clock and public sites redirect, so that would fill the memory.
 */
export const healthCheckAgents = {
    httpAgent: new http.Agent({ keepAlive: false }),
    httpsAgent: new https.Agent({ rejectUnauthorized, keepAlive: false })
};
