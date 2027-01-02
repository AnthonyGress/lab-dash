import { decrypt, isEncrypted } from './crypto';
import { getConfig } from '../services/config-store';
import { HealthTarget, resolveHealthTarget } from '../services/health';
import { DashboardItem } from '../types';

type ItemMatch = {
    item: DashboardItem;
    isPublic: boolean;
};

/**
 * Visits every saved item, group children included, in lookup order: home desktop,
 * home mobile, then each page. `isPublic` is false when the item, its group, or its
 * page is admin-only, the same rule GET /api/config uses to hide items from guests.
 */
const walkItems = (visit: (item: any, isPublic: boolean) => void): void => {
    const config = getConfig();

    const walk = (items: any[] = [], parentIsPublic: boolean): void => {
        for (const item of items) {
            const isPublic = parentIsPublic && item.adminOnly !== true;
            visit(item, isPublic);

            if (item.type === 'group-widget') {
                walk(item.config?.items, isPublic);
            }
        }
    };

    walk(config.layout?.desktop, true);
    walk(config.layout?.mobile, true);
    for (const page of config.pages ?? []) {
        walk(page.layout?.desktop, !page.adminOnly);
        walk(page.layout?.mobile, !page.adminOnly);
    }
};

const findItemMatches = (itemId: string): ItemMatch[] => {
    const matches: ItemMatch[] = [];

    walkItems((item, isPublic) => {
        // Direct match
        if (item.id === itemId) {
            matches.push({ item, isPublic });
            return;
        }

        // Check if this is a dual widget and the itemId is for a position-specific widget
        if (item.type === 'dual-widget' && itemId.startsWith(item.id + '-')) {
            const position = itemId.endsWith('-top') ? 'top' : 'bottom';
            const positionWidget = position === 'top' ? item.config?.topWidget : item.config?.bottomWidget;

            if (positionWidget) {
                // Use a synthetic item with the position-specific config
                matches.push({
                    item: {
                        id: itemId,
                        type: positionWidget.type,
                        config: positionWidget.config
                    } as DashboardItem,
                    isPublic
                });
            }
        }
    });

    return matches;
};

/**
 * Find a dashboard item by its ID across all layouts and pages
 */
export const findItemById = (itemId: string): DashboardItem | null => {
    return findItemMatches(itemId)[0]?.item ?? null;
};

/**
 * True when a guest can see this item in at least one layout.
 */
export const isItemPublic = (itemId: string): boolean => {
    return findItemMatches(itemId).some(match => match.isPublic);
};

/**
 * True when a guest can see at least one item of this type, in any layout.
 */
export const hasPublicItemOfType = (type: string): boolean => {
    let found = false;

    walkItems((item, isPublic) => {
        if (isPublic && item.type === type) found = true;
    });

    return found;
};

/** A saved item whose service is checked for being online. */
export type MonitoredItem = {
    id: string;
    label: string;
    /** Path of the item's icon, as the dashboard shows it */
    icon?: string;
    target: HealthTarget;
    /** The owner asked to be told when this service goes down or comes back */
    notify: boolean;
    /** A guest can see the item in at least one layout */
    isPublic: boolean;
};

const targetName = ({ type, target }: HealthTarget): string => {
    if (type === 'ping') return target;
    try {
        return new URL(target).host;
    } catch {
        return target;
    }
};

/**
 * Every saved item with a health check that is not turned off, each once: the same
 * item is usually saved in both the desktop and the mobile layout. When its copies
 * differ the first one counts, as in findItemById, so an item whose status dot is
 * turned off is not checked because of another copy.
 */
export const listMonitoredItems = (): MonitoredItem[] => {
    const items = new Map<string, MonitoredItem>();
    const disabled = new Set<string>();

    walkItems((item, isPublic) => {
        if (typeof item?.id !== 'string' || !item.id) return;

        const known = items.get(item.id);
        if (known) {
            known.isPublic = known.isPublic || isPublic;
            return;
        }

        if (disabled.has(item.id)) return;

        const target = resolveHealthTarget(item);
        if (target === 'disabled') disabled.add(item.id);
        if (!target || target === 'disabled') return;

        // Group children keep their fields on the item itself, under other names
        const label = [item.label, item.name].find(value => typeof value === 'string' && value.trim());
        const icon = typeof item.icon === 'string' ? item.icon : item.icon?.path;

        items.set(item.id, {
            id: item.id,
            label: label ? String(label).trim() : targetName(target),
            icon: typeof icon === 'string' && icon ? icon : undefined,
            target,
            notify: (item.config?.notifyOnStatusChange ?? item.notifyOnStatusChange) === true,
            isPublic
        });
    });

    return [...items.values()];
};

const normalizeMac = (mac: unknown): string => String(mac ?? '').toLowerCase().replace(/-/g, ':');

/**
 * True when a publicly visible shortcut is configured to wake this MAC address.
 */
export const isPublicWakeTarget = (mac: string): boolean => {
    let allowed = false;

    walkItems((item, isPublic) => {
        // Group children keep the address on the item itself
        const savedMac = item.config?.macAddress ?? item.macAddress;
        if (isPublic && savedMac && normalizeMac(savedMac) === normalizeMac(mac)) {
            allowed = true;
        }
    });

    return allowed;
};

/**
 * Extract connection information from an item's config
 * This function works with the actual stored config (not the filtered frontend config)
 * so it has access to the real password and apiToken values
 */
export const getConnectionInfo = (item: DashboardItem) => {
    const config = item.config || {};

    // Decrypt sensitive values if they are encrypted
    let password = config.password;
    let apiToken = config.apiToken;
    let apiKey = config.apiKey;

    if (password && isEncrypted(password)) {
        password = decrypt(password);
    }

    if (apiToken && isEncrypted(apiToken)) {
        apiToken = decrypt(apiToken);
    }

    if (apiKey && isEncrypted(apiKey)) {
        apiKey = decrypt(apiKey);

        if (!apiKey) {
            console.error(`API key decryption failed for item ${item.id}! Check if the SECRET environment variable is set correctly.`);
        }
    }

    return {
        // Spread original config first
        ...config,
        // Then override with decrypted values (these will take precedence)
        host: config.host || 'localhost',
        port: config.port,
        ssl: config.ssl || false,
        username: config.username,
        password: password, // This will be the decrypted password
        apiToken: apiToken, // This will be the decrypted apiToken
        apiKey: apiKey, // This will be the decrypted apiKey for media servers
        // For torrent clients
        clientType: config.clientType,
        // For other services
        displayName: config.displayName,
        // Security flags (these may or may not be present depending on context)
        _hasPassword: config._hasPassword,
        _hasApiToken: config._hasApiToken
    };
};

/**
 * Get connection info for an item by ID
 */
export const getItemConnectionInfo = (itemId: string) => {
    const item = findItemById(itemId);
    if (!item) {
        console.error(`Item with ID ${itemId} not found in configuration`);
        throw new Error(`Item with ID ${itemId} not found`);
    }

    return getConnectionInfo(item);
};
