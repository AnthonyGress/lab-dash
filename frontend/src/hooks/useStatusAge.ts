import { useEffect, useState } from 'react';

import { ServiceStatus } from '../types/uptime';
import { formatDuration, STATUS_LABELS } from '../utils/uptime';

/** "Online for 3d 4h", counted up while it is on screen. */
export const useStatusAge = (status: ServiceStatus | undefined): string => {
    const [now, setNow] = useState(Date.now);

    useEffect(() => {
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [status?.since]);

    if (!status) return '';
    return `${STATUS_LABELS[status.status]} for ${formatDuration(now - status.since)}`;
};
