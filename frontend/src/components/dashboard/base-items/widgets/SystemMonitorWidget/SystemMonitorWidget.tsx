import { ArrowDownward, ArrowUpward, ErrorOutline } from '@mui/icons-material';
import { Box, Button, CircularProgress, Grid2 as Grid, IconButton, Paper, Tooltip, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { IoInformationCircleOutline } from 'react-icons/io5';
import { PiGlobeSimple, PiGlobeSimpleX } from 'react-icons/pi';

import { DiskUsageBar } from './DiskUsageWidget';
import { GaugeWidget } from './GaugeWidget';
import { DashApi } from '../../../../../api/dash-api';
import { useAppContext } from '../../../../../context/useAppContext';
import { useInternetStatus } from '../../../../../hooks/useInternetStatus';
import { useIsMobile } from '../../../../../hooks/useIsMobile';
import { useLiveData } from '../../../../../hooks/useLiveData';
import { realtime } from '../../../../../realtime/socket';
import { COLORS } from '../../../../../theme/styles';
import { theme } from '../../../../../theme/theme';
import { convertSecondsToUptime, formatBytes } from '../../../../../utils/utils';
import { CenteredModal } from '../../../../modals/CenteredModal';

// Gauge types for configuration
export type GaugeType = 'cpu' | 'temp' | 'ram' | 'network' | 'gpu' | 'gputemp' | 'none';

interface SystemMonitorWidgetProps {
    config?: {
        temperatureUnit?: string;
        gauges?: GaugeType[];
        networkInterface?: string;
        dualWidgetPosition?: 'top' | 'bottom';
        showDiskUsage?: boolean;
        showSystemInfo?: boolean;
        showInternetStatus?: boolean;
        showIP?: boolean;
        ipDisplayType?: 'wan' | 'lan' | 'both';
    };
    editMode?: boolean;
    id?: string;
}

export const SystemMonitorWidget = ({ config, editMode, id }: SystemMonitorWidgetProps) => {
    const { config: globalConfig } = useAppContext();
    const [systemInformation, setSystemInformation] = useState<any>();
    const [memoryInformation, setMemoryInformation] = useState<any>(0);
    const [diskInformation, setDiskInformation] = useState<any>();
    const [networkInformation, setNetworkInformation] = useState<{
        downloadSpeed: number;
        uploadSpeed: number;
        interfaceSpeed?: number; // Network interface speed in Mbps
        iface?: string; // Track the current interface
    }>({
        downloadSpeed: 0,
        uploadSpeed: 0
    });
    const [openSystemModal, setOpenSystemModal] = useState(false);
    const [isFahrenheit, setIsFahrenheit] = useState(config?.temperatureUnit !== 'celsius');
    const { data: liveSystemInfo, error: liveError, loading: isLoading } = useLiveData<any>('system.metrics', id);
    // Only replace the widget with an error while there is no reading to show
    const errorMessage = liveSystemInfo ? null : liveError ?? null;
    const [internetTooltipOpen, setInternetTooltipOpen] = useState(false);
    const [ipAddress, setIPAddress] = useState<{ wan?: string | null; lan?: string | null } | string | null>(null);

    const { internetStatus } = useInternetStatus();

    // Default gauges if not specified in config
    const selectedGauges = config?.gauges || ['cpu', 'temp', 'ram'];

    // Filter out 'none' option from selected gauges
    const visibleGauges = selectedGauges.filter(gauge => gauge !== 'none');

    // Get display options from config (default to true for backward compatibility)
    const showDiskUsage = config?.showDiskUsage !== false;
    const showSystemInfo = config?.showSystemInfo !== false;
    const showInternetStatus = config?.showInternetStatus !== false;
    const showIP = config?.showIP ?? (config as any)?.showPublicIP ?? false;

    const isMobile = useIsMobile();

    // Determine if we're inside a dual widget and adjust positioning
    const isDualWidget = config?.dualWidgetPosition !== undefined;
    const isBottomWidget = config?.dualWidgetPosition === 'bottom';

    // Default styles for the info button
    const infoButtonStyles = {
        position: 'absolute',
        top: -5,
        left: -5,
        zIndex: 99
    };

    // Adjust styles when in a dual widget
    if (isDualWidget) {
        // For top widget in dual, default style is fine
        // For bottom widget in dual, adjust the top position
        if (isBottomWidget) {
            infoButtonStyles.top = 0;
        }
    }

    // Helper function to convert temperature based on unit
    const formatTemperature = (tempCelsius: number): number => {
        if (isFahrenheit) {
            return Math.round((tempCelsius * 9/5) + 32);
        }
        return Math.round(tempCelsius);
    };

    // Helper function to format network speed with appropriate units (KB/s or MB/s)
    const formatNetworkSpeed = (bytesPerSecond: number): { value: number; unit: string; normalizedValue: number; display: string } => {
        // Handle undefined or null values
        if (bytesPerSecond === undefined || bytesPerSecond === null) {
            return { value: 0, unit: 'KB/s', normalizedValue: 0, display: '  0 KB' };
        }

        // Calculate normalized value in Mbps - ensure tiny values still show up on gauge
        const mbps = bytesPerSecond * 8 / 1000000; // Convert to Mbps

        // If there's any activity at all, ensure it shows at least 1% on the gauge
        // This makes even tiny network activity visible
        const normalizedMbps = bytesPerSecond > 0 ? Math.max(mbps, 30) : 0;

        let value = 0;
        let unit = '';
        let display = '';

        // If less than 1000 KB/s, show in KB/s
        if (bytesPerSecond < 1000 * 1024) {
            value = Math.round(bytesPerSecond / 1024); // Convert to KB/s
            unit = 'KB/s';
            // Pad the number to 3 characters and add the unit without /s
            display = value.toString().padStart(3, ' ') + ' KB';
        } else {
            // Otherwise show in MB/s
            value = Math.round(bytesPerSecond / (1024 * 1024));
            unit = 'MB/s';
            // Pad the number to 3 characters and add the unit without /s
            display = value.toString().padStart(3, ' ') + ' MB';
        }

        return { value, unit, normalizedValue: normalizedMbps, display };
    };

    const getRamPercentage = (systemData: any) => {
        let totalPercentage = 0;

        if (systemData?.memory?.total && systemData?.memory?.active) {
            totalPercentage = Math.round((systemData.memory.active / systemData.memory.total) * 100);
        }
        setMemoryInformation(totalPercentage);
    };

    const getNetworkInformation = (systemData: any) => {
        if (systemData?.network) {
            const currentIface = systemData.network.iface;

            // Use provided interface speed or default to 1000 Mbps (1 Gbps)
            const interfaceSpeed = systemData.network.speed || 1000;

            setNetworkInformation({
                downloadSpeed: systemData.network.rx_sec,
                uploadSpeed: systemData.network.tx_sec,
                interfaceSpeed: interfaceSpeed,
                iface: currentIface
            });
        } else {
            // Only log once if there's no network data
            if (networkInformation.iface) {
                setNetworkInformation({
                    downloadSpeed: 0,
                    uploadSpeed: 0,
                    iface: undefined
                });
            }
        }
    };

    const getMainDiskInfo = async (systemData: any) => {
        try {
            const disks = systemData?.disk;

            if (!disks || !disks.length) {
                throw new Error('No disks found');
            }
            // Filter out network shares or unwanted mounts (e.g., "//network-share")
            const validDisks = disks.filter((disk: { fs: string; }) => !disk.fs.startsWith('//'));

            if (!validDisks.length) {
                throw new Error('No valid disks found');
            }

            // Find the main disk (largest storage space)
            const systemVolumeDisk = validDisks.find((disk: { mount: string; }) => disk.mount === '/System/Volumes/Data');

            // If found, use it. Otherwise, pick the largest disk.
            const mainDisk = systemVolumeDisk ?? validDisks.reduce((prev: { size: number; }, current: { size: number; }) =>
                current.size > prev.size ? current : prev
            );

            // Get total and used space in GB
            const totalSpaceGB = (mainDisk.size / 1e9)?.toFixed(0); // Convert bytes to GB
            const usedSpaceGB = (mainDisk.used / 1e9)?.toFixed(0); // Convert bytes to GB

            setDiskInformation({
                mount: mainDisk.mount,
                totalSpace: totalSpaceGB,
                usedSpace: usedSpaceGB,
                usedPercentage: mainDisk.use
            });

            return {
                mount: mainDisk.mount,
                totalSpace: totalSpaceGB,
                usedSpace: usedSpaceGB,
            };
        } catch (err) {
            console.error('Error getting disk info:', err);
            return null;
        }
    };

    // Render a specific gauge based on type
    const renderGauge = (gaugeType: GaugeType, scale: number = 1) => {
        // Pre-calculate network values outside the switch statement
        const downloadSpeed = formatNetworkSpeed(networkInformation.downloadSpeed);
        const uploadSpeed = formatNetworkSpeed(networkInformation.uploadSpeed);

        // Get interface speed in Mbps (already in correct units)
        const interfaceSpeed = networkInformation.interfaceSpeed || 1000; // Default to 1 Gbps (in Mbps)

        switch (gaugeType) {
        case 'cpu':
            return <GaugeWidget
                title='CPU'
                value={systemInformation?.cpu?.currentLoad ? Math.round(systemInformation?.cpu?.currentLoad) : 0}
                isDualWidget={isDualWidget}
            />;
        case 'temp':
            return <GaugeWidget
                title='TEMP'
                value={systemInformation?.cpu?.main ? formatTemperature(systemInformation?.cpu?.main) : 0}
                temperature
                isFahrenheit={isFahrenheit}
                isDualWidget={isDualWidget}
            />;
        case 'ram':
            return <GaugeWidget
                title='RAM'
                value={memoryInformation}
                isDualWidget={isDualWidget}
            />;
        case 'gpu':
            return <GaugeWidget
                title='GPU'
                value={systemInformation?.gpu?.usage ? Math.round(systemInformation.gpu.usage) : 0}
                isDualWidget={isDualWidget}
            />;
        case 'gputemp':
            return <GaugeWidget
                title='GPU'
                value={systemInformation?.gpu?.temperature ? formatTemperature(systemInformation.gpu.temperature) : 0}
                temperature
                isFahrenheit={isFahrenheit}
                isDualWidget={isDualWidget}
            />;
        case 'network':
            return (
                <Box position='relative'>
                    <GaugeWidget
                        title='NET'
                        value={downloadSpeed.normalizedValue} // Use normalized value (MB/s) for the gauge fill
                        total={interfaceSpeed}
                        isDualWidget={isDualWidget}
                        customContent={
                            <Box sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: '100%',
                                height: '70%', // Use most of the gauge height
                                pt: 0.5,
                                ml: { xs: 10.75, md: 6.75 }
                            }}>
                                {/* Container for both rows with fixed width icon column */}
                                <Box sx={{
                                    display: 'grid',
                                    gridTemplateColumns: '24px 60px', // Fixed widths for both columns
                                    width: '85%',
                                    gap: 0.2,
                                    alignItems: 'center'
                                }}>
                                    {/* Upload row */}
                                    <Box sx={{
                                        display: 'flex',
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        height: '100%',
                                        width: '24px', // Fixed width
                                    }}>
                                        <ArrowUpward sx={{
                                            color: 'text.primary',
                                            fontSize: {
                                                xs: isDualWidget ? 11 : 13,
                                                sm: 14,
                                                md: 17,
                                                lg: 17,
                                                xl: 18
                                            }
                                        }} />
                                    </Box>
                                    <Box sx={{
                                        display: 'flex',
                                        justifyContent: 'flex-start',
                                        alignItems: 'center',
                                        width: '100%',
                                        minWidth: '40px' // Minimum width to prevent resizing
                                    }}>
                                        <Typography
                                            fontWeight='medium'
                                            sx={{
                                                width: '100%',
                                                fontSize: {
                                                    xs: isDualWidget ? 8 : 10,
                                                    sm: 10,
                                                    md: 12,
                                                    lg: 12,
                                                    xl: 14
                                                },
                                                lineHeight: 1.2,
                                                whiteSpace: 'nowrap',
                                                display: 'block',
                                                textAlign: 'left'
                                            }}
                                        >
                                            {uploadSpeed.display}
                                        </Typography>
                                    </Box>

                                    {/* Download row */}
                                    <Box sx={{
                                        display: 'flex',
                                        justifyContent: 'center',
                                        alignItems: 'center',
                                        height: '100%',
                                        width: '24px', // Fixed width
                                    }}>
                                        <ArrowDownward sx={{
                                            color: 'text.primary',
                                            fontSize: {
                                                xs: isDualWidget ? 11 : 13,
                                                sm: 14,
                                                md: 17,
                                                lg: 17,
                                                xl: 18
                                            }
                                        }} />
                                    </Box>
                                    <Box sx={{
                                        display: 'flex',
                                        justifyContent: 'flex-start',
                                        alignItems: 'center',
                                        width: '100%',
                                        minWidth: '40px' // Minimum width to prevent resizing
                                    }}>
                                        <Typography
                                            fontWeight='medium'
                                            sx={{
                                                width: '100%',
                                                fontSize: {
                                                    xs: isDualWidget ? 8 : 10,
                                                    sm: 10,
                                                    md: 12,
                                                    lg: 12,
                                                    xl: 14
                                                },
                                                lineHeight: 1.2,
                                                whiteSpace: 'nowrap',
                                                display: 'block',
                                                textAlign: 'left'
                                            }}
                                        >
                                            {downloadSpeed.display}
                                        </Typography>
                                    </Box>
                                </Box>
                            </Box>
                        }
                    />
                </Box>
            );
        default:
            return null;
        }
    };

    // The server pushes fresh readings; nothing is polled from here
    useEffect(() => {
        if (!liveSystemInfo) return;

        setSystemInformation(liveSystemInfo);
        getRamPercentage(liveSystemInfo);
        getNetworkInformation(liveSystemInfo);
        getMainDiskInfo(liveSystemInfo);
    }, [liveSystemInfo]);

    useEffect(() => {
        // Update temperature unit preference from config
        setIsFahrenheit(config?.temperatureUnit !== 'celsius');
    }, [config?.temperatureUnit]);

    // Close internet tooltip when clicking outside
    useEffect(() => {
        const handleClickOutside = () => {
            if (internetTooltipOpen) {
                setInternetTooltipOpen(false);
            }
        };

        if (internetTooltipOpen) {
            document.addEventListener('click', handleClickOutside);
        }

        return () => {
            document.removeEventListener('click', handleClickOutside);
        };
    }, [internetTooltipOpen]);

    // Fetch IP addresses when showIP is enabled
    useEffect(() => {
        if (showIP && internetStatus === 'online') {
            const fetchIPs = async () => {
                const ips = await DashApi.getIPAddresses();
                const ipType = config?.ipDisplayType || 'wan';

                if (ipType === 'both') {
                    setIPAddress({ wan: ips.wan, lan: ips.lan });
                } else if (ipType === 'lan') {
                    setIPAddress(ips.lan);
                } else {
                    setIPAddress(ips.wan);
                }
            };
            fetchIPs();
        } else {
            setIPAddress(null);
        }
    }, [showIP, internetStatus, config?.ipDisplayType]);

    // Determine layout styles based on dual widget position
    const containerStyles = {
        width: '100%',
        justifyContent: 'center',
        mt: isDualWidget ? -2 : -1 // Less top margin in dual widget
    };

    // The AMD graphics card of the host, when it has one
    const gpu = systemInformation?.gpu;
    const temperatureSuffix = `°${isFahrenheit ? 'F' : 'C'}`;

    // Set gap between gauges based on dual widget status and screen size
    const gapSize = isDualWidget
        ? (isMobile ? 0.5 : 1)  // Smaller gap in dual widget, especially on mobile
        : 2;                    // Normal gap otherwise

    // If there's an error, show full-screen error message
    if (errorMessage) {
        return (
            <Box sx={{
                height: '100%',
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                p: 2
            }}>
                <Typography variant='subtitle1' align='center' sx={{ mb: 1 }}>
                    {!errorMessage || errorMessage === 'null' ? 'Error fetching system data' : errorMessage}
                </Typography>
                <Button
                    variant='contained'
                    color='primary'
                    onClick={realtime.reconnect}
                    disabled={isLoading}
                    sx={{ mt: 2 }}
                >
                    {isLoading ? 'Retrying...' : 'Retry'}
                </Button>
            </Box>
        );
    }

    // Loading state
    if (isLoading && !systemInformation) {
        return (
            <Box sx={{
                height: '100%',
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center'
            }}>
                <Box sx={{ textAlign: 'center' }}>
                    <Typography variant='body2' sx={{ mb: 2 }}>Loading system data...</Typography>
                    <CircularProgress size={30} />
                </Box>
            </Box>
        );
    }

    return (
        <Grid container gap={0} sx={{ display: 'flex', width: '100%', justifyContent: 'center' }}>
            {showSystemInfo && (
                <div
                    onPointerDownCapture={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <IconButton
                        sx={infoButtonStyles}
                        onClick={() => setOpenSystemModal(true)}
                    >
                        <IoInformationCircleOutline style={{ color: theme.palette.text.primary, fontSize: '1.5rem' }}/>
                    </IconButton>
                </div>
            )}

            {/* Internet Status Indicator - only show when not in edit mode and enabled in config */}
            {!editMode && showInternetStatus && (
                <div
                    onPointerDownCapture={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <Tooltip
                        title={
                            <Box>
                                <Typography variant='body2' sx={{ textAlign: 'center' }}>
                                    {internetStatus === 'online' ? 'Internet Connected' : internetStatus === 'offline' ? 'No Internet Connection' : 'Checking Internet...'}
                                </Typography>
                                {showIP && ipAddress && internetStatus === 'online' && (
                                    <Box sx={{ mt: 0.5 }}>
                                        {typeof ipAddress === 'object' ? (
                                            <>
                                                {ipAddress.wan && (
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                                                        <Typography variant='caption'>WAN:</Typography>
                                                        <Typography variant='caption'>{ipAddress.wan}</Typography>
                                                    </Box>
                                                )}
                                                {ipAddress.lan && (
                                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                                                        <Typography variant='caption'>LAN:</Typography>
                                                        <Typography variant='caption'>{ipAddress.lan}</Typography>
                                                    </Box>
                                                )}
                                            </>
                                        ) : (
                                            <Typography variant='caption' sx={{ display: 'block', textAlign: 'right' }}>
                                                {(config?.ipDisplayType || 'wan') === 'wan' ? 'WAN: ' : 'LAN: '}{ipAddress}
                                            </Typography>
                                        )}
                                    </Box>
                                )}
                            </Box>
                        }
                        arrow
                        placement='left'
                        open={internetTooltipOpen}
                        onClose={() => {
                            // Add a small delay to prevent immediate closing
                            setTimeout(() => setInternetTooltipOpen(false), 100);
                        }}
                        disableHoverListener
                        disableFocusListener
                        disableTouchListener
                        PopperProps={{
                            disablePortal: false,
                        }}
                        slotProps={{
                            tooltip: {
                                sx: {
                                    fontSize: 14,
                                },
                            },
                        }}
                    >
                        <IconButton
                            sx={{
                                position: 'absolute',
                                top: isDualWidget ? (isBottomWidget ? 0 : -5) : -5,
                                right: -5,
                                zIndex: 99
                            }}
                            onClick={(e) => {
                                e.stopPropagation();
                                setInternetTooltipOpen(!internetTooltipOpen);
                            }}
                        >
                            {internetStatus === 'online' ? (
                                <PiGlobeSimple style={{ color: theme.palette.text.primary, fontSize: '1.4rem' }} />
                            ) : internetStatus === 'offline' ? (
                                <PiGlobeSimpleX style={{ color: theme.palette.text.primary, fontSize: '1.4rem' }} />
                            ) : (
                                <PiGlobeSimple style={{ color: 'gray', fontSize: '1.4rem' }} />
                            )}
                        </IconButton>
                    </Tooltip>
                </div>
            )}

            <Grid container
                gap={gapSize}
                sx={containerStyles}
                flexWrap='nowrap' // Key change: force gauges to stay on one line
                justifyContent='center'
                alignItems='center'
            >
                {visibleGauges.map((gaugeType, index) => (
                    <Grid key={index} sx={{
                        // Reduce size when in dual widget to fit better
                        transform: isDualWidget ? 'scale(0.9)' : 'none',
                        // Center each gauge properly
                        display: 'flex',
                        justifyContent: 'center',
                        // Add negative margin when in dual widget to bring gauges closer
                        ...(isDualWidget && isMobile ? { mx: -0.5 } : {})
                    }}>
                        {renderGauge(gaugeType)}
                    </Grid>
                ))}
            </Grid>
            <Box p={1} width={'92%'} mt={isDualWidget ? -2 : -1}>
                {showDiskUsage && <DiskUsageBar totalSpace={diskInformation?.totalSpace ? diskInformation?.totalSpace : 0} usedSpace={diskInformation?.usedSpace ? diskInformation?.usedSpace : 0} usedPercentage={diskInformation?.usedPercentage ? diskInformation?.usedPercentage : 0}/>}
            </Box>
            <CenteredModal open={openSystemModal} handleClose={() => setOpenSystemModal(false)} title='System Information' width={isMobile ? '90vw' :'30vw'} height='60vh'>
                <Box component={Paper} p={2} sx={{ backgroundColor: COLORS.GRAY }} elevation={0}>
                    {showSystemInfo && (
                        <>
                            <Typography><b>Processor:</b> {systemInformation?.cpu?.physicalCores} Core {systemInformation?.cpu?.manufacturer} {systemInformation?.cpu?.brand}</Typography>
                            <Typography><b>Architecture:</b> {systemInformation?.system?.arch} </Typography>
                            <Typography><b>Memory:</b> {`${systemInformation?.memory?.totalInstalled} GB`} </Typography>
                            <Typography><b>OS:</b> {systemInformation?.system?.distro} {systemInformation?.system?.codename} {systemInformation?.system?.release}</Typography>
                            <Typography><b>Kernel:</b> {systemInformation?.system?.kernel}</Typography>
                            <Typography><b>Uptime:</b> {convertSecondsToUptime(systemInformation?.system?.uptime)}</Typography>
                            <Typography><b>CPU Temperature:</b> {systemInformation?.cpu?.main ? formatTemperature(systemInformation?.cpu?.main) : 0}°{isFahrenheit ? 'F' : 'C'}</Typography>
                            {gpu && (
                                <>
                                    <Typography><b>GPU:</b> {gpu.vendor}</Typography>
                                    {gpu.usage != null && <Typography><b>GPU Usage:</b> {Math.round(gpu.usage)}%</Typography>}
                                    {gpu.temperature != null && <Typography><b>GPU Temperature:</b> {formatTemperature(gpu.temperature)}{temperatureSuffix}</Typography>}
                                    {gpu.memoryTemperature != null && <Typography><b>VRAM Temperature:</b> {formatTemperature(gpu.memoryTemperature)}{temperatureSuffix}</Typography>}
                                    {gpu.vramUsed != null && gpu.vramTotal != null && <Typography><b>VRAM Usage:</b> {formatBytes(gpu.vramUsed)} / {formatBytes(gpu.vramTotal)}</Typography>}
                                    {gpu.fanSpeed != null && <Typography><b>GPU Fan:</b> {gpu.fanSpeed} RPM</Typography>}
                                </>
                            )}
                            <Typography><b>Internet Status:</b> {internetStatus === 'online' ? 'Connected' : internetStatus === 'offline' ? 'Disconnected' : '⏳ Checking...'}</Typography>
                            <Typography><b>Disk Mount:</b> {diskInformation?.mount}</Typography>
                            <Typography><b>Disk Usage:</b> {`${diskInformation?.usedPercentage?.toFixed(0)}%`}</Typography>
                            <Typography><b>Disk Total:</b> {`${diskInformation?.totalSpace} GB`}</Typography>
                        </>
                    )}
                    {systemInformation?.network && (
                        <>
                            <Typography><b>Network Interface:</b> {systemInformation.network.iface}</Typography>
                            <Typography>
                                <b>Upload Speed:</b> {formatNetworkSpeed(systemInformation.network.tx_sec).value} {formatNetworkSpeed(systemInformation.network.tx_sec).unit}
                            </Typography>
                            <Typography>
                                <b>Download Speed:</b> {formatNetworkSpeed(systemInformation.network.rx_sec).value} {formatNetworkSpeed(systemInformation.network.rx_sec).unit}
                            </Typography>
                        </>
                    )}
                </Box>
            </CenteredModal>
        </Grid>
    );
};
