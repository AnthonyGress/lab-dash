import axios from 'axios';
import { Request, Response, Router } from 'express';
import os from 'os';

import { getOptionalUser } from '../middleware/auth.middleware';
import { getConfig } from '../services/config-store';

export const healthRoute = Router();

// Overridable so tests can answer the lookup themselves instead of reaching the internet
const WAN_IP_LOOKUP_URL = process.env.WAN_IP_LOOKUP_URL || 'https://api.ipify.org?format=json';

// Helper function to get LAN IP address
const getLanIP = (): string | null => {
    const interfaces = os.networkInterfaces();

    // Priority order: en0 (WiFi/Ethernet on macOS), eth0 (Ethernet on Linux), wlan0 (WiFi on Linux)
    const priorityInterfaces = ['en0', 'eth0', 'wlan0'];

    // First try priority interfaces
    for (const ifaceName of priorityInterfaces) {
        const iface = interfaces[ifaceName];
        if (iface) {
            for (const details of iface) {
                if (details.family === 'IPv4' && !details.internal) {
                    return details.address;
                }
            }
        }
    }

    // Fallback: find first non-internal IPv4 address
    for (const ifaceName in interfaces) {
        const iface = interfaces[ifaceName];
        if (iface) {
            for (const details of iface) {
                if (details.family === 'IPv4' && !details.internal) {
                    return details.address;
                }
            }
        }
    }

    return null;
};

type ShownAddresses = 'wan' | 'lan' | 'both';

/** The addresses the dashboard shows to everyone who opens it, or undefined when it shows none. */
const publicAddresses = (): ShownAddresses | undefined => {
    // Dashboards saved by older versions have the setting under its former name
    const config = getConfig() as ReturnType<typeof getConfig> & { showPublicIP?: boolean };

    return config.showIP ?? config.showPublicIP ? config.ipDisplayType || 'wan' : undefined;
};

// Endpoint to get the WAN and LAN IP addresses. Admins get both; everyone else only
// what the dashboard is set to show, with null for an address that it does not.
healthRoute.get('/ip', async (req: Request, res: Response): Promise<void> => {
    try {
        const allowed = getOptionalUser(req)?.role === 'admin' ? 'both' : publicAddresses();
        if (!allowed) {
            res.status(401).json({ message: 'Authentication required' });
            return;
        }

        // Get LAN IP synchronously
        const lanIP = allowed === 'wan' ? null : getLanIP();

        // Get WAN IP asynchronously
        let wanIP: string | null = null;
        if (allowed !== 'lan') {
            try {
                const response = await axios.get(WAN_IP_LOOKUP_URL, {
                    timeout: 5000
                });
                wanIP = response.data.ip;
            } catch (error) {
                console.error('Failed to fetch WAN IP:', error);
            }
        }

        res.json({
            wan: wanIP,
            lan: lanIP
        });
    } catch (error) {
        console.error('Failed to fetch IP addresses:', error);
        res.status(500).json({ error: 'Failed to fetch IP addresses' });
    }
});
