import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import { Box, CardContent, Tooltip, Typography } from '@mui/material';
import { memo, useMemo } from 'react';

import { SkeletonRows, TextSkeleton, UptimeRowSkeleton } from './WidgetSkeletons';
import { useLiveData } from '../../../../hooks/useLiveData';
import { useStatusAge } from '../../../../hooks/useStatusAge';
import { ServiceStatusName, UptimeRow } from '../../../../types/uptime';
import { formatLatency, formatUptime, STATUS_COLORS, STATUS_LABELS } from '../../../../utils/uptime';
import { getIconPath } from '../../../../utils/utils';
import { HeartbeatBar } from '../../../uptime/HeartbeatBar';

type UptimeWidgetProps = {
    config?: {
        displayName?: string;
        showLabel?: boolean;
        showResponseTime?: boolean;
    };
    id?: string;
};

// Whatever needs attention is at the top
const ORDER: Record<ServiceStatusName, number> = { offline: 0, pending: 1, online: 2 };

const Row = memo(({ row, showResponseTime }: { row: UptimeRow; showResponseTime: boolean }) => {
    const age = useStatusAge(row);

    return (
        <Box
            data-testid='uptime-row'
            sx={{
                mb: 1.5,
                '&:last-child': { mb: 0 },
                p: 1,
                borderRadius: '4px',
                backgroundColor: 'rgba(255,255,255,0.05)',
                width: '100%',
                boxSizing: 'border-box'
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1, mb: 0.75 }}>
                <Tooltip title={age} arrow placement='top'>
                    <Box
                        aria-label={STATUS_LABELS[row.status]}
                        sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, backgroundColor: STATUS_COLORS[row.status] }}
                    />
                </Tooltip>
                {row.icon && (
                    <img
                        src={getIconPath(row.icon)}
                        alt=''
                        style={{ width: 18, height: 18, flexShrink: 0, objectFit: 'contain' }}
                        onError={event => {
                            (event.target as HTMLImageElement).style.display = 'none';
                        }}
                    />
                )}
                <Typography variant='body2' noWrap sx={{ fontSize: '0.8rem', minWidth: 0, flexShrink: 1 }}>
                    {row.label}
                </Typography>
                {row.notify && (
                    <Tooltip title='Notifies on status change' arrow placement='top'>
                        <NotificationsActiveIcon sx={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', flexShrink: 0 }} />
                    </Tooltip>
                )}
                <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'baseline', gap: 1, flexShrink: 0 }}>
                    {showResponseTime && row.status === 'online' && (
                        <Typography variant='caption' sx={{ color: 'rgba(255,255,255,0.7)' }}>
                            {formatLatency(row.latencyMs)}
                        </Typography>
                    )}
                    <Tooltip title='Uptime, last 24 hours' arrow placement='top'>
                        <Typography variant='caption' sx={{ fontWeight: 600, color: row.status === 'offline' ? STATUS_COLORS.offline : 'white' }}>
                            {row.status === 'offline' ? 'Down' : formatUptime(row.uptime24h)}
                        </Typography>
                    </Tooltip>
                </Box>
            </Box>
            <HeartbeatBar beats={row.beats} height={14} />
        </Box>
    );
});
Row.displayName = 'UptimeRow';

/** Every service the dashboard checks, with its recent checks and uptime. */
export const UptimeWidget = ({ config, id }: UptimeWidgetProps) => {
    const { data, error, loading } = useLiveData<UptimeRow[]>('uptime.overview', id, Boolean(id));
    const showLabel = config?.showLabel !== false;
    const showResponseTime = config?.showResponseTime !== false;
    const name = config?.displayName || 'Uptime';

    const rows = useMemo(
        // Sorting is stable, so services with the same state keep the order of the dashboard
        () => (Array.isArray(data) ? [...data].sort((a, b) => ORDER[a.status] - ORDER[b.status]) : []),
        [data]
    );
    const up = rows.filter(row => row.status !== 'offline').length;

    return (
        <CardContent sx={{
            height: '100%',
            padding: 2,
            maxWidth: '100%',
            width: '100%',
            minHeight: 0,
            boxSizing: 'border-box'
        }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', color: 'white', width: '100%' }}>
                {showLabel && (
                    <Box sx={{ display: 'flex', alignItems: 'center', mb: 1, width: '100%' }}>
                        <MonitorHeartIcon sx={{ mr: 1 }} />
                        <Typography variant='h6' noWrap sx={{ color: 'white' }}>{name}</Typography>
                    </Box>
                )}

                {loading ? (
                    <TextSkeleton width={90} sx={{ mx: 1, mb: 0.5 }} />
                ) : (
                    <Typography variant='caption' sx={{ px: 1, mb: 0.5, color: 'white' }}>
                        {data ? `${up} of ${rows.length} up` : ''}
                    </Typography>
                )}

                <Box sx={{
                    px: 1.5,
                    pt: 1.5,
                    pb: 1,
                    overflowY: loading ? 'hidden' : 'auto',
                    flex: '1 1 0',
                    minHeight: 0,
                    width: '100%',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(0,0,0,0.1)',
                    boxSizing: 'border-box'
                }}>
                    {loading && <SkeletonRows row={UptimeRowSkeleton} />}
                    {!data && error && (
                        <Typography variant='caption' sx={{ display: 'block', textAlign: 'center', color: 'rgba(255,255,255,0.7)' }}>
                            {error}
                        </Typography>
                    )}
                    {data && rows.length === 0 && (
                        <Typography variant='caption' sx={{ display: 'block', textAlign: 'center', color: 'rgba(255,255,255,0.7)' }}>
                            No services are checked yet. A shortcut with a URL or a health check appears here.
                        </Typography>
                    )}
                    {rows.map(row => <Row key={row.id} row={row} showResponseTime={showResponseTime} />)}
                </Box>
            </Box>
        </CardContent>
    );
};
