import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import { Box, CardContent, Tooltip, Typography } from '@mui/material';
import { memo, useMemo, useState } from 'react';

import { CORNER_BUTTON_SIZE, UptimeSortMenu } from './UptimeSortMenu';
import { SkeletonRows, TextSkeleton, UptimeRowSkeleton } from './WidgetSkeletons';
import { useAppContext } from '../../../../context/useAppContext';
import { useGridBreakpoint } from '../../../../hooks/useGridBreakpoint';
import { useLiveData } from '../../../../hooks/useLiveData';
import { useStatusAge } from '../../../../hooks/useStatusAge';
import { UptimeRow } from '../../../../types/uptime';
import { getReadingOrder } from '../../../../utils/dashboard-grid';
import {
    arrangeUptimeRows,
    formatLatency,
    formatUptime,
    SortDirection,
    STATUS_COLORS,
    STATUS_LABELS,
    toUptimeSort,
    UptimeSort
} from '../../../../utils/uptime';
import { getIconPath } from '../../../../utils/utils';
import { HeartbeatBar } from '../../../uptime/HeartbeatBar';

type UptimeWidgetProps = {
    config?: {
        displayName?: string;
        showLabel?: boolean;
        showResponseTime?: boolean;
        sort?: string;
        sortDirection?: string;
    };
    id?: string;
};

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

/** The services whose shortcuts are on the dashboard being viewed, with their recent checks and uptime. */
export const UptimeWidget = ({ config, id }: UptimeWidgetProps) => {
    const { data, error, loading } = useLiveData<UptimeRow[]>('uptime.overview', id, Boolean(id));
    const showLabel = config?.showLabel !== false;
    const showResponseTime = config?.showResponseTime !== false;
    const name = config?.displayName || 'Uptime';

    const { config: appConfig, dashboardLayout, currentPageId, editMode, isAdmin, updateItem } = useAppContext();
    const breakpoint = useGridBreakpoint();
    const variant = breakpoint === 'xs' ? 'mobile' : 'desktop';

    // Only admins can save the order. Anyone else reorders their own view, until the page is reloaded.
    const [ownSort, setOwnSort] = useState<{ sort: UptimeSort; sortDirection: SortDirection } | null>(null);
    const savedSort = { sort: toUptimeSort(config?.sort), sortDirection: config?.sortDirection === 'desc' ? 'desc' as const : 'asc' as const };
    const { sort, sortDirection } = (!isAdmin && ownSort) || savedSort;
    const changeSort = (nextSort: UptimeSort, nextDirection: SortDirection) => {
        const next = { sort: nextSort, sortDirection: nextDirection };
        if (isAdmin && id) updateItem(id, { config: { ...config, ...next } });
        else setOwnSort(next);
    };

    const order = useMemo(() => {
        // The layout on screen can be ahead of the saved one
        const layouts = [
            { pageId: null, saved: appConfig?.layout[variant] ?? [] },
            ...(appConfig?.pages ?? []).map(page => ({ pageId: page.id, saved: page.layout?.[variant] ?? [] }))
        ].map(({ pageId, saved }) => (pageId === currentPageId ? dashboardLayout : saved));
        return getReadingOrder(layouts, breakpoint);
    }, [appConfig, dashboardLayout, currentPageId, breakpoint, variant]);

    const rows = useMemo(
        () => (Array.isArray(data) ? arrangeUptimeRows(data, order, sort, sortDirection) : []),
        [data, order, sort, sortDirection]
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
            <UptimeSortMenu sort={sort} direction={sortDirection} editMode={editMode} onChange={changeSort} />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', color: 'white', width: '100%' }}>
                {showLabel && (
                    <Box sx={{
                        display: 'flex',
                        alignItems: 'center',
                        mb: 1,
                        width: '100%',
                        boxSizing: 'border-box',
                        // Keeps a long name clear of the corner buttons
                        pr: `${CORNER_BUTTON_SIZE * (editMode ? 2 : 1) - 16}px`
                    }}>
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
                            No services on this dashboard are checked yet. A shortcut with a URL or a health check appears here.
                        </Typography>
                    )}
                    {rows.map(row => <Row key={row.id} row={row} showResponseTime={showResponseTime} />)}
                </Box>
            </Box>
        </CardContent>
    );
};
