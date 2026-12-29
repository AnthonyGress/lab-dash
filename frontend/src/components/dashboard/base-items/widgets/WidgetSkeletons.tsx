import { Box, Grid2 as Grid, Skeleton, SxProps, Theme } from '@mui/material';
import React from 'react';

import { loadingProps } from './loadingProps';

type TextSkeletonProps = {
    width: number | string;
    /** Font size and line height of the text being stood in for, so the line is as tall as the real one */
    fontSize?: string;
    lineHeight?: number;
    sx?: SxProps<Theme>;
};

/** One line of text. Defaults to the size of the caption text the widgets are mostly made of. */
export const TextSkeleton = ({ width, fontSize = '0.75rem', lineHeight = 1.66, sx }: TextSkeletonProps) => (
    <Skeleton variant='text' width={width} sx={[{ fontSize, lineHeight, flexShrink: 0, maxWidth: '100%' }, ...(Array.isArray(sx) ? sx : [sx])]} />
);

// The card every list widget draws its rows in
const rowSx = {
    mb: 1.5,
    '&:last-child': { mb: 0 },
    p: 1,
    borderRadius: '4px',
    backgroundColor: 'rgba(255,255,255,0.05)',
    width: '100%',
    boxSizing: 'border-box'
};

/** A download or a queue entry: status icon, name and ETA, progress bar, speed and size */
export const TransferRowSkeleton = () => (
    <Box sx={rowSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
            <Skeleton variant='circular' width={20} height={20} sx={{ flexShrink: 0 }} />
            <TextSkeleton width='45%' fontSize='0.8rem' sx={{ ml: 0.5, flexShrink: 1 }} />
            <TextSkeleton width={70} sx={{ ml: 'auto' }} />
        </Box>
        <Skeleton variant='rounded' height={4} sx={{ mt: 0.5, borderRadius: 2 }} />
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.2 }}>
            <TextSkeleton width={60} fontSize='0.7rem' />
            <TextSkeleton width={90} />
        </Box>
    </Box>
);

/** Someone watching on a media server: cover art, title and state, user and progress */
export const SessionRowSkeleton = () => (
    <Box sx={rowSx}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', width: '100%', gap: 1 }}>
            <Skeleton variant='rounded' width={40} height={40} sx={{ flexShrink: 0 }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                    <TextSkeleton width='50%' fontSize='0.8rem' sx={{ flexShrink: 1 }} />
                    <TextSkeleton width={60} sx={{ ml: 'auto' }} />
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.2 }}>
                    <TextSkeleton width={90} sx={{ flexShrink: 1 }} />
                    <TextSkeleton width={80} />
                </Box>
            </Box>
        </Box>
    </Box>
);

/** A media request: poster, title and year above the profile, status chip on the right */
export const RequestRowSkeleton = () => (
    <Box sx={rowSx}>
        <Box sx={{ display: 'flex', alignItems: 'stretch', width: '100%', gap: 1, minHeight: '85px' }}>
            <Skeleton variant='rounded' width={57} height={85} sx={{ flexShrink: 0 }} />
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <Box>
                    <TextSkeleton width='60%' fontSize='0.8rem' sx={{ mb: 0.5 }} />
                    {/* Year, then the line that lists the seasons of a show and stays empty for a movie */}
                    <Box sx={{ pt: 0.25 }}>
                        <TextSkeleton width='35%' sx={{ mb: 0.05 }} />
                        <TextSkeleton width='35%' sx={{ visibility: 'hidden' }} />
                    </Box>
                </Box>
                <TextSkeleton width='45%' />
            </Box>
            <Skeleton variant='rounded' width={70} height='1.25rem' sx={{ flexShrink: 0, borderRadius: 4 }} />
        </Box>
    </Box>
);

/** A note in the list: title and date, then the first line of the text */
export const NoteRowSkeleton = () => (
    <Box sx={rowSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
            <TextSkeleton width='50%' fontSize='1rem' sx={{ flexShrink: 1 }} />
            <TextSkeleton width={60} fontSize='0.7rem' sx={{ ml: 'auto' }} />
        </Box>
        <TextSkeleton width='80%' fontSize='0.8rem' sx={{ mt: 0.5 }} />
    </Box>
);

/** A monitored service: status dot and name, uptime, then the bar of recent checks */
export const UptimeRowSkeleton = () => (
    <Box sx={rowSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1, mb: 0.75 }}>
            <Skeleton variant='circular' width={10} height={10} sx={{ flexShrink: 0 }} />
            <TextSkeleton width='40%' fontSize='0.8rem' lineHeight={1.43} sx={{ flexShrink: 1 }} />
            <TextSkeleton width={45} sx={{ ml: 'auto' }} />
        </Box>
        <Skeleton variant='rounded' height={14} sx={{ borderRadius: '2px' }} />
    </Box>
);

const repeat = (Row: React.ComponentType, count: number) =>
    Array.from({ length: count }, (_, index) => <Row key={index} />);

type SkeletonRowsProps = {
    row: React.ComponentType;
    count?: number;
};

/**
 * Rows for a list whose frame is already on screen. The list should not scroll
 * while they show: rows that do not fit are simply cut off.
 */
export const SkeletonRows = ({ row, count = 3 }: SkeletonRowsProps) => (
    <Box {...loadingProps}>{repeat(row, count)}</Box>
);

type ListWidgetSkeletonProps = SkeletonRowsProps & {
    /** Columns of the two-line summary under the list, the label column included */
    footerColumns?: number;
};

/**
 * Everything below the title of a download client or media server widget:
 * the count, the framed list and the summary under it.
 */
export const ListWidgetSkeleton = ({ row, count = 3, footerColumns = 2 }: ListWidgetSkeletonProps) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%' }} {...loadingProps}>
        <Box sx={{ flexGrow: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', mb: 1, width: '100%' }}>
            <TextSkeleton width={70} sx={{ mx: 1, mb: 0.5 }} />
            <Box sx={{
                px: 1.5,
                pt: 1.5,
                pb: 1,
                overflow: 'hidden',
                flex: '1 1 0',
                minHeight: 0,
                mb: 1,
                width: '100%',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '4px',
                backgroundColor: 'rgba(0,0,0,0.1)',
                boxSizing: 'border-box'
            }}>
                {repeat(row, count)}
            </Box>
        </Box>
        <Box sx={{ mt: 'auto', pt: 1, borderTop: '1px solid rgba(255,255,255,0.1)', width: '100%' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%' }}>
                {Array.from({ length: footerColumns }, (_, column) => (
                    <Box key={column} sx={{ display: 'flex', flexDirection: 'column', alignItems: column === 0 ? 'flex-start' : 'flex-end' }}>
                        <TextSkeleton width={column === 0 ? 85 : 65} sx={{ mb: 0.5 }} />
                        <TextSkeleton width={column === 0 ? 85 : 65} />
                    </Box>
                ))}
            </Box>
        </Box>
    </Box>
);

const StatTiles = () => (
    <Grid container spacing={0.4} sx={{ flex: 1 }}>
        {Array.from({ length: 4 }, (_, index) => (
            <Grid key={index} size={{ xs: 6 }}>
                {/* A tile is never shorter than its icon and two lines of text */}
                <Skeleton variant='rounded' sx={{ height: '100%', minHeight: '68px' }} />
            </Grid>
        ))}
    </Grid>
);

/** Four statistic tiles under an icon and a name */
export const StatTilesSkeleton = ({ showLabel }: { showLabel?: boolean }) => (
    <Box sx={{ p: 0.5, height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }} {...loadingProps}>
        {showLabel && <TextSkeleton width={110} fontSize='1rem' lineHeight={1.6} sx={{ mb: 1 }} />}
        <StatTiles />
    </Box>
);

type DnsBlockerSkeletonProps = {
    /** The widget shows its logo and name above the tiles */
    showLabel?: boolean;
    /** The pause button is on screen (it is hidden in edit mode) */
    showAction?: boolean;
};

/** The four statistic tiles of the Pi-hole and AdGuard Home widgets, under their header row */
export const DnsBlockerSkeleton = ({ showLabel, showAction }: DnsBlockerSkeletonProps) => (
    <Box sx={{ p: 0.5, height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }} {...loadingProps}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                {showLabel && (
                    <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.5 }}>
                        <Skeleton variant='circular' width={30} height={30} />
                        <TextSkeleton width={80} fontSize='1rem' lineHeight={1.6} sx={{ ml: 0.5 }} />
                    </Box>
                )}
            </Box>
            {showAction && <Skeleton variant='rounded' width={80} height={25} sx={{ ml: 'auto' }} />}
        </Box>
        <StatTiles />
    </Box>
);
