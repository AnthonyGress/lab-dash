import { Box, SxProps, Theme } from '@mui/material';
import { memo } from 'react';

import { Beat } from '../../types/uptime';
import { BEAT_STATUS, STATUS_COLORS, STATUS_LABELS } from '../../utils/uptime';

type Props = {
    beats: Beat[];
    /** Bars drawn. Older checks are left out; missing ones are drawn empty, so the bar never changes width */
    slots?: number;
    height?: number;
    sx?: SxProps<Theme>;
};

const EMPTY_COLOR = 'rgba(255,255,255,0.15)';

const describe = ([at, result, ms]: Beat): string => {
    const time = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const status = BEAT_STATUS[result] ?? 'offline';
    return status === 'online' ? `${time}: answered in ${ms} ms` : `${time}: ${STATUS_LABELS[status].toLowerCase()}`;
};

/** The most recent checks of a service, oldest on the left, one bar each. */
export const HeartbeatBar = memo(({ beats, slots = 30, height = 18, sx }: Props) => {
    const shown = beats.slice(-slots);
    const answered = shown.filter(([, result]) => result === 1).length;

    return (
        <Box
            role='img'
            aria-label={shown.length === 0 ? 'No checks yet' : `Last ${shown.length} checks: ${answered} answered`}
            sx={[{ display: 'flex', alignItems: 'stretch', gap: '2px', height, width: '100%', minWidth: 0 }, ...(Array.isArray(sx) ? sx : [sx])]}
        >
            {Array.from({ length: slots }, (_, slot) => {
                const beat = shown[slot - (slots - shown.length)];
                return (
                    <Box
                        key={slot}
                        title={beat ? describe(beat) : undefined}
                        data-result={beat ? BEAT_STATUS[beat[1]] : 'none'}
                        sx={{
                            flex: '1 1 0',
                            minWidth: 0,
                            borderRadius: '2px',
                            backgroundColor: beat ? STATUS_COLORS[BEAT_STATUS[beat[1]] ?? 'offline'] : EMPTY_COLOR
                        }}
                    />
                );
            })}
        </Box>
    );
});
HeartbeatBar.displayName = 'HeartbeatBar';
