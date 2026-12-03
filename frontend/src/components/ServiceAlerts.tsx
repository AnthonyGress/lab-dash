import { useEffect, useRef } from 'react';

import { ToastManager } from './toast/ToastManager';
import { useLiveData } from '../hooks/useLiveData';
import { ServiceAlert } from '../types/uptime';
import { describeAlerts } from '../utils/uptime';

const TOAST_MS = 8000;

/**
 * Says so, while the dashboard is open, when a service the owner follows goes
 * down or comes back. Renders nothing itself.
 */
export const ServiceAlerts = () => {
    const { data } = useLiveData<ServiceAlert[]>('service.alerts');
    // undefined until the first list arrived: what happened before the page opened is not news
    const seen = useRef<Set<string> | undefined>(undefined);

    useEffect(() => {
        if (!Array.isArray(data)) return;

        const fresh = seen.current ? data.filter(alert => !seen.current!.has(alert.id)) : [];
        seen.current = new Set([...(seen.current ?? []), ...data.map(alert => alert.id)]);
        if (fresh.length === 0) return;

        const message = describeAlerts(fresh);
        if (fresh.some(alert => alert.status === 'offline')) ToastManager.error(message, TOAST_MS);
        else ToastManager.success(message, TOAST_MS);
    }, [data]);

    return null;
};
