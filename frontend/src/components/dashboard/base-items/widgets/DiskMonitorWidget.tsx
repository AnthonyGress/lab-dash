import { Box, CardContent, Grid2 as Grid, Skeleton, Tooltip, Typography, useMediaQuery } from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FaHdd } from 'react-icons/fa';

import { loadingProps } from './loadingProps';
import { TextSkeleton } from './WidgetSkeletons';
import { useLiveData } from '../../../../hooks/useLiveData';
import { theme } from '../../../../theme/theme';

interface DiskInfo {
    fs: string;
    type: string;
    size: number;
    used: number;
    available: number;
    use: number;
    mount: string;
}

interface DiskSelection {
    mount: string;
    customName: string;
    showMountPath?: boolean;
}

interface DiskMonitorWidgetProps {
    config?: {
        selectedDisks?: DiskSelection[];
        showIcons?: boolean;
        showMountPath?: boolean;
        showName?: boolean;
        layout?: '2x2' | '2x4' | '1x5';
        dualWidgetPosition?: 'top' | 'bottom';
    };
    editMode?: boolean;
    id?: string;
}

export const DiskMonitorWidget = ({ config, id }: DiskMonitorWidgetProps) => {
    // Pushed by the server, and only when disk usage actually changes
    const { data: disks, error: liveError, loading: isLoading } = useLiveData<DiskInfo[]>('system.disks', id);
    const diskData = useMemo(() => (Array.isArray(disks) ? disks : []).filter((disk: DiskInfo) =>
        // Filter out network shares or unwanted mounts
        !disk.fs.startsWith('//') &&
        disk.size > 0 &&
        disk.mount !== '/dev' &&
        disk.mount !== '/proc' &&
        disk.mount !== '/sys' &&
        !disk.mount.startsWith('/snap/')
    ), [disks]);
    const error = disks ? null : liveError ? 'Failed to fetch disk information' : null;
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const isLargeOrSmaller = useMediaQuery(theme.breakpoints.down('xl'));

    // Get config options with defaults
    const selectedDisks = config?.selectedDisks || [];
    const showIcons = config?.showIcons !== false;
    const showName = config?.showName !== false;
    const isDualWidget = config?.dualWidgetPosition !== undefined;
    // Force 2x2 layout for dual widgets to maintain standard widget height
    const layout = isDualWidget ? '2x2' : (config?.layout || '2x2');

    // Helper function to format space dynamically (GB or TB)
    const formatSpace = (bytes: number): string => {
        if (bytes === 0) return '0 GB';
        const gb = bytes / (1024 ** 3);

        // For large and smaller screens, don't show decimals
        if (isLargeOrSmaller) {
            if (gb >= 1000) {
                return `${Math.round(gb / 1000)} TB`;
            }
            return `${Math.round(gb)} GB`;
        }

        // For XL screens, show decimals
        if (gb >= 1000) {
            return `${(gb / 1000).toFixed(1)} TB`;
        }
        return `${gb.toFixed(1)} GB`;
    };

    // Create display disks with custom names
    const displayDisks = selectedDisks
        .map(selected => {
            const diskInfo = diskData.find(disk => disk.mount === selected.mount);
            return diskInfo ? {
                ...diskInfo,
                customName: selected.customName || selected.mount
            } : null;
        })
        .filter(Boolean) as (DiskInfo & { customName: string })[];

    // Get max disks based on layout
    const getMaxDisks = () => {
        switch (layout) {
        case '2x2': return 4;
        case '2x4': return 8;
        case '1x5': return 5;
        default: return 4;
        }
    };

    const gridDisks = displayDisks.slice(0, getMaxDisks());

    // The settings say which disks will show, so each one gets a placeholder until the readings arrive
    const pendingDisks = isLoading ? selectedDisks.slice(0, getMaxDisks()) : [];

    // 2x2 and 2x4 have two columns, 1x5 has one
    const gridSize = layout === '1x5' ? 12 : 6;

    // Single column: everything left aligned. Two columns: each one against its own edge.
    const getAlignment = (index: number) => (layout === '1x5' || index % 2 === 0 ? 'flex-start' : 'flex-end');

    const DiskItemSkeleton = ({ showMountPath }: { showMountPath?: boolean }) => (
        <Box
            sx={{
                p: 1,
                borderRadius: 1,
                backgroundColor: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                width: '100%',
                height: 'fit-content'
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', flex: 1, minWidth: 0, gap: 1 }}>
                    {showIcons && <Skeleton variant='rounded' width={16} height={16} sx={{ flexShrink: 0 }} />}
                    <TextSkeleton width='40%' fontSize='0.7rem' lineHeight={1.57} sx={{ flexShrink: 1 }} />
                    {showMountPath && <TextSkeleton width='25%' fontSize='0.6rem' sx={{ flexShrink: 1 }} />}
                </Box>
                <TextSkeleton width={32} fontSize='0.65rem' lineHeight={1.43} sx={{ ml: 1 }} />
            </Box>
            <Skeleton variant='rounded' height={3} sx={{ borderRadius: 2, mb: 0.3 }} />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                <TextSkeleton width={60} fontSize='0.65rem' sx={{ flexShrink: 1 }} />
                <TextSkeleton width={60} fontSize='0.65rem' sx={{ flexShrink: 1 }} />
            </Box>
        </Box>
    );

    const DiskItem = ({ disk, diskConfig }: { disk: DiskInfo & { customName: string }, diskConfig: DiskSelection }) => {
        const mountPathRef = useRef<HTMLElement>(null);
        const [showTooltip, setShowTooltip] = useState(false);

        // Calculate accurate usage percentage and ensure data consistency
        const usedSpace = disk.used;
        const totalSpace = disk.size;
        const calculatedFreeSpace = totalSpace - usedSpace; // Calculate free space from total - used
        const calculatedUsagePercent = totalSpace > 0 ? (usedSpace / totalSpace) * 100 : 0;

        // Use the calculated values for consistency
        const displayUsagePercent = calculatedUsagePercent;
        const displayFreeSpace = calculatedFreeSpace;

        useEffect(() => {
            const element = mountPathRef.current;
            if (element) {
                // Check if text is truncated
                setShowTooltip(element.scrollWidth > element.clientWidth);
            }
        }, [disk.mount]);

        return (
            <Box
                sx={{
                    p: 1,
                    borderRadius: 1,
                    backgroundColor: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    width: '100%',
                    height: 'fit-content',
                    '&:hover': {
                        backgroundColor: 'rgba(255, 255, 255, 0.08)'
                    }
                }}
            >
                {/* Disk Header - Custom name and mount path on same line */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', flex: 1, minWidth: 0 }}>
                        {showIcons && (
                            <Box sx={{ mr: 1, display: 'flex', alignItems: 'center' }}>
                                <FaHdd size={16} color='white' />
                            </Box>
                        )}
                        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography
                                variant='subtitle2'
                                sx={{
                                    fontSize: '0.7rem',
                                    fontWeight: 600,
                                    color: 'white',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                    flex: '0 0 auto',
                                    maxWidth: '60%'
                                }}
                            >
                                {disk.customName}
                            </Typography>
                            {diskConfig.showMountPath && (
                                showTooltip ? (
                                    <Tooltip
                                        title={disk.mount}
                                        arrow
                                        enterDelay={1000}
                                        placement='top'
                                        slotProps={{
                                            tooltip: {
                                                sx: {
                                                    fontSize: 14,
                                                },
                                            },
                                        }}
                                    >
                                        <Typography
                                            ref={mountPathRef}
                                            variant='caption'
                                            sx={{
                                                fontSize: '0.6rem',
                                                color: 'rgba(255,255,255,0.7)',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                                flex: '1 1 auto'
                                            }}
                                        >
                                            {disk.mount}
                                        </Typography>
                                    </Tooltip>
                                ) : (
                                    <Typography
                                        ref={mountPathRef}
                                        variant='caption'
                                        sx={{
                                            fontSize: '0.6rem',
                                            color: 'rgba(255,255,255,0.7)',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap',
                                            flex: '1 1 auto'
                                        }}
                                    >
                                        {disk.mount}
                                    </Typography>
                                )
                            )}
                        </Box>
                    </Box>
                    <Typography
                        variant='body2'
                        sx={{
                            fontSize: '0.65rem',
                            fontWeight: 600,
                            color: 'white',
                            ml: 1
                        }}
                    >
                        {displayUsagePercent.toFixed(1)}%
                    </Typography>
                </Box>

                {/* Usage Bar */}
                <Box sx={{ position: 'relative', height: 3, borderRadius: 2, overflow: 'hidden', mb: 0.3 }}>
                    <Box
                        sx={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            width: '100%',
                            height: '100%',
                            backgroundColor: 'rgba(255, 255, 255, 0.1)'
                        }}
                    />
                    <Tooltip
                        title={`Used: ${formatSpace(usedSpace)} / ${formatSpace(totalSpace)}`}
                        arrow
                        placement='top'
                    >
                        <Box
                            sx={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                width: `${displayUsagePercent}%`,
                                height: '100%',
                                backgroundColor: 'primary.main',
                                cursor: 'pointer'
                            }}
                        />
                    </Tooltip>
                </Box>

                {/* Space Info */}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Typography
                        variant='caption'
                        sx={{
                            fontSize: '0.65rem',
                            color: 'white',
                            flex: '0 1 auto',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                        }}
                    >
                        {isLargeOrSmaller ? 'F:' : 'Free:'} {formatSpace(displayFreeSpace)}
                    </Typography>
                    <Typography
                        variant='caption'
                        sx={{
                            color: 'white',
                            fontSize: '0.65rem',
                            flex: '0 0 auto',
                            textAlign: 'right'
                        }}
                    >
                        {isLargeOrSmaller ? 'T:' : 'Total:'} {formatSpace(totalSpace)}
                    </Typography>
                </Box>
            </Box>
        );
    };

    return (
        <CardContent sx={{
            height: '100%',
            padding: '0 !important', // Remove all default padding
            maxWidth: '100%',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            boxSizing: 'border-box'
        }}>
            <Box sx={{
                flex: 1,
                color: 'white',
                width: '100%',
                padding: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative'
            }}>

                {/* Conditionally rendered title */}
                {showName && (
                    <Box
                        sx={{
                            position: 'absolute',
                            top: layout === '2x2' ? 0 : 3,
                            left: 16,
                            color: 'white',
                            fontSize: '1.1rem',
                            zIndex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 0.5
                        }}
                    >
                        <FaHdd size={18} color='white' />
                        <Typography
                            variant='h6'
                            sx={{
                                color: 'white',
                                fontSize: '1.1rem',
                            }}
                        >
                            Disk Monitor
                        </Typography>
                    </Box>
                )}
                {error ? (
                    <Box sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center'
                    }}>
                        <Typography variant='body2' sx={{ textAlign: 'center', mb: 1 }}>
                            Configuration Error
                        </Typography>
                        <Typography variant='caption' sx={{ color: 'rgba(255,255,255,0.7)', textAlign: 'center' }}>
                            {error}
                        </Typography>
                    </Box>
                ) : (gridDisks.length === 0 && pendingDisks.length === 0) ? (
                    <Box sx={{
                        color: 'rgba(255,255,255,0.5)',
                        fontSize: '0.85rem'
                    }}>
                        No disks configured
                    </Box>
                ) : (
                    <Box sx={{
                        width: '100%',
                        height: layout === '2x4' || layout === '1x5' ? '100%' : 'auto',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        mt: 3
                    }}>
                        <Grid container spacing={layout === '2x2' ? 0.75 : 1} sx={{
                            width: '100%',
                            maxWidth: '100%'
                        }} {...(pendingDisks.length > 0 ? loadingProps : {})}>
                            {pendingDisks.map((pending, index) => (
                                <Grid key={`${pending.mount}-${index}`} size={gridSize} sx={{
                                    display: 'flex',
                                    justifyContent: getAlignment(index),
                                    alignItems: 'stretch',
                                }}>
                                    <DiskItemSkeleton showMountPath={pending.showMountPath} />
                                </Grid>
                            ))}
                            {gridDisks.map((disk, index) => {
                                // Find the disk configuration
                                const diskConfig = selectedDisks.find(d => d.mount === disk.mount) || { mount: disk.mount, customName: disk.customName };

                                return (
                                    <Grid key={disk.mount} size={gridSize} sx={{
                                        display: 'flex',
                                        justifyContent: getAlignment(index),
                                        alignItems: 'stretch',
                                    // minHeight: layout === '2x2' ? '60px' : layout === '1x5' ? '100%' : '100%'
                                    }}>
                                        <DiskItem disk={disk} diskConfig={diskConfig} />
                                    </Grid>
                                );
                            })}
                        </Grid>
                    </Box>
                )}
            </Box>
        </CardContent>
    );
};
