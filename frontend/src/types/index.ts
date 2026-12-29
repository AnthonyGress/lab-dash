export enum ITEM_TYPE {
    WEATHER_WIDGET = 'weather-widget',
    DATE_TIME_WIDGET = 'date-time-widget',
    SYSTEM_MONITOR_WIDGET = 'system-monitor-widget',
    DISK_MONITOR_WIDGET = 'disk-monitor-widget',
    DOWNLOAD_CLIENT = 'download-client',
    TORRENT_CLIENT = 'torrent-client', // Legacy support - maps to DOWNLOAD_CLIENT
    PIHOLE_WIDGET = 'pihole-widget',
    ADGUARD_WIDGET = 'adguard-widget',
    MEDIA_SERVER_WIDGET = 'media-server-widget',
    MEDIA_REQUEST_MANAGER_WIDGET = 'media-request-manager-widget',
    NOTES_WIDGET = 'notes-widget',
    SONARR_WIDGET = 'sonarr-widget',
    RADARR_WIDGET = 'radarr-widget',
    UPTIME_WIDGET = 'uptime-widget',
    VESTIGO_WIDGET = 'vestigo-widget',
    DUAL_WIDGET = 'dual-widget',
    GROUP_WIDGET = 'group-widget',
    APP_SHORTCUT = 'app-shortcut',
    PLACEHOLDER = 'placeholder',
    // Legacy placeholder types - keeping for backward compatibility
    BLANK_APP = 'blank-app',
    BLANK_WIDGET = 'blank-widget',
    BLANK_ROW = 'blank-row',
    PAGE = 'page'
}

export enum DOWNLOAD_CLIENT_TYPE {
    QBITTORRENT = 'qbittorrent',
    DELUGE = 'deluge',
    TRANSMISSION = 'transmission',
    SABNZBD = 'sabnzbd',
    NZBGET = 'nzbget'
}

// Legacy support
export enum TORRENT_CLIENT_TYPE {
    QBITTORRENT = 'qbittorrent',
    DELUGE = 'deluge',
    TRANSMISSION = 'transmission',
}

export type GridBreakpoint = 'xs' | 'sm' | 'md' | 'lg';

export type GridPoint = {
    x: number;
    y: number;
};

export type GridSize = {
    w: number;
    h: number;
};

export type GridRect = GridPoint & GridSize;

/** Where an item sits on the dashboard grid, in grid cells, for each screen size. */
export type DashboardGridPlacement = {
    rects: Partial<Record<GridBreakpoint, GridRect>>;
};

/** How a shortcut's online dot is checked. 'none' turns the check off. */
export type HealthCheckType = 'http' | 'ping' | 'none';

export type NewItem = {
    name?: string;
    icon?: { path: string; name: string; source?: string };
    url?: string;
    label: string;
    type: string;
    showLabel?: boolean;
    adminOnly?: boolean;
    config?: {
        temperatureUnit?: string;
        healthUrl?: string;
        healthCheckType?: string;
        /** Tell subscribed devices when this service goes down or comes back */
        notifyOnStatusChange?: boolean;
        // Security flags for sensitive data
        _hasApiToken?: boolean;
        _hasPassword?: boolean;
        [key: string]: any;
    };
}

export type Icon = {
    path: string;
    name: string;
    source?: string;
    guidelines?: string;
}

export type SearchProvider = {
    name: string;
    url: string;
}

export type Page = {
    id: string;
    name: string;
    adminOnly?: boolean;
    layout: {
        desktop: DashboardItem[];
        mobile: DashboardItem[];
    };
}

export type Config = {
    layout: {
        desktop: DashboardItem[];
        mobile: DashboardItem[];
    },
    pages?: Page[];
    title?: string;
    backgroundImage?: string;
    search?: boolean;
    searchProvider?: SearchProvider;
    showInternetIndicator?: boolean;
    showIP?: boolean;
    ipDisplayType?: 'wan' | 'lan' | 'both';
    isSetupComplete?: boolean;
    lastSeenVersion?: string;
    defaultNoteFontSize?: string;
    themeColor?: string;
    /** How often services are checked, and how many failed checks in a row count as down */
    monitoring?: {
        intervalSeconds?: number;
        retries?: number;
    };
}

export type UploadImageResponse = {
    message: string;
    filePath: string;
}

export type DashboardLayout = {
    layout: {
        desktop: DashboardItem[];
        mobile: DashboardItem[];
    }
}

export type DashboardItem = {
    id: string;
    label: string;
    type: string;
    url?: string;
    icon?: { path: string; name: string; source?: string; };
    showLabel?: boolean;
    adminOnly?: boolean;
    grid?: DashboardGridPlacement;
    config?: {
        temperatureUnit?: string;
        healthUrl?: string;
        healthCheckType?: string;
        /** Tell subscribed devices when this service goes down or comes back */
        notifyOnStatusChange?: boolean;
        // Security flags for sensitive data
        _hasApiToken?: boolean;
        _hasPassword?: boolean;
        [key: string]: any;
    };
};

