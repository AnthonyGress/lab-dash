import { Box, Skeleton, Typography } from '@mui/material';

import { HeartbeatBar } from './HeartbeatBar';
import { useLiveData } from '../../hooks/useLiveData';
import { useStatusAge } from '../../hooks/useStatusAge';
import { ServiceUptime } from '../../types/uptime';
import { formatLatency, formatUptime, STATUS_COLORS } from '../../utils/uptime';
import { loadingProps } from '../dashboard/base-items/widgets/loadingProps';

const Figure = ({ label, value }: { label: string; value: string }) => (
    <Box sx={{ minWidth: 0 }}>
        <Typography variant='caption' sx={{ display: 'block', color: 'rgba(255,255,255,0.7)', lineHeight: 1.3 }}>
            {label}
        </Typography>
        <Typography variant='body2' sx={{ fontWeight: 600 }}>{value}</Typography>
    </Box>
);

type Props = {
    itemId: string;
    name?: string;
};

/** Recent checks, uptime and response time of the service behind a dashboard item. */
export const UptimeDetails = ({ itemId, name }: Props) => {
    const { data, error } = useLiveData<ServiceUptime>('service.uptime', itemId);
    const age = useStatusAge(data);

    if (!data) {
        return error ? (
            <Typography variant='body2' sx={{ p: 2 }}>{error}</Typography>
        ) : (
            <Box sx={{ p: 2, width: 260 }} {...loadingProps}>
                <Skeleton variant='text' width={150} />
                <Skeleton variant='rounded' height={18} sx={{ my: 1 }} />
                <Skeleton variant='text' width={220} />
            </Box>
        );
    }

    return (
        <Box sx={{ p: 2, width: 260, maxWidth: '80vw', color: 'white' }}>
            {name && <Typography variant='subtitle2' noWrap sx={{ mb: 0.5 }}>{name}</Typography>}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, backgroundColor: STATUS_COLORS[data.status] }} />
                <Typography variant='body2'>{age}</Typography>
            </Box>
            <HeartbeatBar beats={data.beats} slots={40} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, mt: 1.5 }}>
                <Figure label='24 hours' value={formatUptime(data.uptime24h)} />
                <Figure label='30 days' value={formatUptime(data.uptime30d)} />
                <Figure label='Response' value={formatLatency(data.latencyMs)} />
            </Box>
        </Box>
    );
};
