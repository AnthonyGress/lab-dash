import { Box, Button, Grid2 as Grid, Paper, Typography } from '@mui/material';
import { ReactNode } from 'react';
import { FaCalendarWeek, FaFire, FaGamepad, FaHourglassHalf } from 'react-icons/fa';

import { StatTilesSkeleton } from './WidgetSkeletons';
import { useAppContext } from '../../../../context/useAppContext';
import { useLiveData } from '../../../../hooks/useLiveData';
import { realtime } from '../../../../realtime/socket';
import { formatNumber } from '../../../../utils/utils';

type VestigoStats = {
    weekHours: number;
    lifetimeHours: number;
    games: number;
    streakDays: number;
    lastPlayed: string | null;
};

type VestigoWidgetProps = {
    config?: {
        host?: string;
        port?: string;
        ssl?: boolean;
        showLabel?: boolean;
        displayName?: string;
    };
    id?: string;
};

type TileProps = { icon: ReactNode; label: string; value: string; color: string; onClick?: () => void };

const Tile = ({ icon, label, value, color, onClick }: TileProps) => (
    <Grid size={{ xs: 6 }}>
        <Paper
            elevation={0}
            onClick={onClick}
            sx={{
                backgroundColor: color,
                p: '5px 8px',
                minHeight: '60px',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                fontSize: '1.4rem',
                cursor: onClick ? 'pointer' : 'grab',
                '&:hover': { opacity: onClick ? 0.9 : 1, boxShadow: onClick ? 2 : 0 }
            }}
        >
            {icon}
            <Typography variant='body2' align='center' sx={{ fontSize: '0.75rem' }}>{label}</Typography>
            <Typography variant='subtitle2' align='center' fontWeight='bold' sx={{ fontSize: '0.95rem', lineHeight: 1 }}>
                {value}
            </Typography>
        </Paper>
    </Grid>
);

/** Playtime, games and the current streak from a Vestigo server. */
export const VestigoWidget = ({ config, id }: VestigoWidgetProps) => {
    const { editMode } = useAppContext();
    const isConfigured = Boolean(config?.host);
    const { data, error, loading } = useLiveData<VestigoStats>('vestigo.stats', id, isConfigured);

    const showLabel = config?.showLabel !== false;
    const name = config?.displayName || 'Vestigo';
    const host = config?.host?.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const url = `${config?.ssl ? 'https' : 'http'}://${host}:${config?.port || '7720'}`;
    const open = editMode ? undefined : () => window.open(url, '_blank');

    if (!isConfigured || (error && !data)) {
        return (
            <Box sx={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', p: 2 }}>
                <Typography variant='subtitle1' align='center'>
                    {isConfigured ? error : 'Please configure the Vestigo widget in settings'}
                </Typography>
                {isConfigured && (
                    <Button variant='contained' color='primary' sx={{ mt: 2 }} onClick={realtime.reconnect}>Retry</Button>
                )}
            </Box>
        );
    }

    if (loading || !data) return <StatTilesSkeleton showLabel={showLabel} />;

    const days = data.streakDays === 1 ? 'day' : 'days';

    return (
        <Box sx={{ p: 0.5, height: '100%', display: 'flex', flexDirection: 'column' }}>
            {showLabel && (
                <Box
                    onClick={open}
                    sx={{ display: 'flex', alignItems: 'center', mb: 1, cursor: open ? 'pointer' : 'grab', '&:hover': { opacity: open ? 0.8 : 1 } }}
                >
                    <FaGamepad size={26} style={{ flexShrink: 0 }} />
                    <Typography variant='h6' noWrap sx={{ fontSize: '1rem', ml: 1, flexShrink: 0, maxWidth: '60%' }}>{name}</Typography>
                    {data.lastPlayed && (
                        <Typography variant='caption' noWrap title={`Last played: ${data.lastPlayed}`} sx={{ ml: 'auto', pl: 1, minWidth: 0 }}>
                            {data.lastPlayed}
                        </Typography>
                    )}
                </Box>
            )}
            <Grid container spacing={0.4} sx={{ flex: 1 }}>
                <Tile icon={<FaCalendarWeek />} label='This Week' value={`${formatNumber(data.weekHours)} h`} color='#006179' onClick={open} />
                <Tile icon={<FaHourglassHalf />} label='All Time' value={`${formatNumber(data.lifetimeHours)} h`} color='#004A28' onClick={open} />
                <Tile icon={<FaGamepad />} label='Games' value={formatNumber(data.games)} color='#4B3B8F' onClick={open} />
                <Tile icon={<FaFire />} label='Streak' value={`${formatNumber(data.streakDays)} ${days}`} color='#8E5B0A' onClick={open} />
            </Grid>
        </Box>
    );
};
