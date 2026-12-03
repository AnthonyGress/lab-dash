import { GridPoint } from './index';

export interface GroupItem {
    id: string;
    name: string;
    url: string;
    icon?: string;
    isWol?: boolean;
    macAddress?: string;
    broadcastAddress?: string;
    port?: number;
    healthUrl?: string;
    healthCheckType?: string;
    notifyOnStatusChange?: boolean;
    adminOnly?: boolean;
    showLabel?: boolean;
    /**
     * The cell of the group's grid the shortcut is in: column and row, from 0.
     * Missing on groups saved before shortcuts could be placed.
     */
    cell?: GridPoint;
    [key: string]: any;
}
