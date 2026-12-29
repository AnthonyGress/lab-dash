import { Server } from 'http';

import { GatewayOptions, RealtimeGateway } from './gateway';
import { Registry } from './registry';
import { registerArrTopics } from './topics/arr';
import { registerDnsBlockerTopics } from './topics/dns-blockers';
import { registerDownloadClientTopics } from './topics/download-clients';
import { pushMonitorChanges, registerHealthTopics } from './topics/health';
import { registerMediaTopics } from './topics/media';
import { registerSystemTopics } from './topics/system';
import { registerVestigoTopics } from './topics/vestigo';
import { registerWeatherTopics } from './topics/weather';

/** Every live topic and action the dashboard offers. New integrations are added here. */
export const createRegistry = (): Registry => {
    const registry = new Registry();
    registerSystemTopics(registry);
    registerHealthTopics(registry);
    registerDownloadClientTopics(registry);
    registerDnsBlockerTopics(registry);
    registerArrTopics(registry);
    registerMediaTopics(registry);
    registerVestigoTopics(registry);
    registerWeatherTopics(registry);
    return registry;
};

/** Serves the realtime WebSocket on the same port as the HTTP server. */
export const attachRealtime = (
    server: Server,
    options: Partial<GatewayOptions> = {}
): RealtimeGateway => {
    const gateway = new RealtimeGateway(server, { registry: createRegistry(), ...options });
    // A service going down reaches open dashboards at once instead of at the next poll
    pushMonitorChanges(gateway.hub);
    return gateway;
};
