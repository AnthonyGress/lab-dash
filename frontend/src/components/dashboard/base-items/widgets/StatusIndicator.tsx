import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { Box, Popover, Tooltip } from '@mui/material';
import React, { useState } from 'react';

import { useServiceStatus } from '../../../../hooks/useServiceStatus';
import { COLORS } from '../../../../theme/styles';
import { HealthCheckType } from '../../../../types';
import { ServiceStatusName } from '../../../../types/uptime';
import { STATUS_COLORS, STATUS_LABELS } from '../../../../utils/uptime';
import { isValidHttpUrl } from '../../../../utils/utils';
import { UptimeDetails } from '../../../uptime/UptimeDetails';

type StatusIndicatorProps = {
    itemId?: string;
    url?: string;
    healthCheckType?: HealthCheckType;
    /** While the dashboard is being arranged the dot only shows the state: a press there starts a drag */
    editMode?: boolean;
};

const DOT_COLORS: Record<ServiceStatusName, string> = { online: 'green', pending: STATUS_COLORS.pending, offline: 'red' };

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ itemId, url, healthCheckType = 'http', editMode = false }) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const isDisabled = healthCheckType === 'none';
    // For ping type, we don't need to validate the URL format
    const isPingType = healthCheckType === 'ping';
    const isValidUrl = isPingType || (url && isValidHttpUrl(url));

    // Without an item ID nothing is subscribed, so the server sends nothing either
    const status = useServiceStatus(isValidUrl && !isDisabled ? itemId : null);

    if (isDisabled || !url || (!isPingType && !isValidHttpUrl(url))) return null;

    const dotColor = status ? DOT_COLORS[status] : 'gray';
    const tooltipText = status ? STATUS_LABELS[status] : 'Unknown';
    const canOpen = Boolean(itemId) && !editMode;

    const open = (event: React.SyntheticEvent<HTMLElement>) => {
        // The dot sits on top of a shortcut: a press on it must not open the shortcut too
        event.preventDefault();
        event.stopPropagation();
        if (canOpen) setAnchor(event.currentTarget);
    };

    return (
        <>
            <Tooltip title={tooltipText} arrow placement='top' slotProps={{
                tooltip: {
                    sx: {
                        fontSize: 14,
                    },
                },
            }}>
                <Box
                    role={canOpen ? 'button' : undefined}
                    tabIndex={canOpen ? 0 : undefined}
                    aria-label={`Status: ${tooltipText}${canOpen ? '. Show uptime' : ''}`}
                    onClick={open}
                    onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
                        if (event.key === 'Enter' || event.key === ' ') open(event);
                    }}
                    sx={{
                        position: 'absolute',
                        bottom: 4,
                        right: 4,
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        backgroundColor: dotColor,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 10,
                        // Force pixel-perfect centering
                        lineHeight: 0,
                        textAlign: 'center'
                    }}
                >
                    {status === 'online' && (
                        <KeyboardArrowUpIcon sx={{
                            color: 'white',
                            fontSize: 14
                        }} />
                    )}
                    {status === 'offline' && (
                        <KeyboardArrowDownIcon sx={{
                            color: 'white',
                            fontSize: 14
                        }} />
                    )}
                </Box>
            </Tooltip>
            {/* Mounted only while open: the history is not watched for every shortcut on the page */}
            {anchor && itemId && (
                <Popover
                    open
                    anchorEl={anchor}
                    onClose={() => setAnchor(null)}
                    anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
                    transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                    // Presses inside the details belong to the details, not to the shortcut or a drag underneath
                    onClick={event => event.stopPropagation()}
                    onPointerDown={event => event.stopPropagation()}
                    slotProps={{
                        paper: {
                            sx: {
                                backgroundColor: COLORS.TRANSPARENT_DARK_GRAY,
                                backgroundImage: 'none',
                                backdropFilter: 'blur(6px)',
                                border: `1px solid ${COLORS.BORDER}`,
                                borderRadius: 2,
                                mb: 1
                            }
                        }
                    }}
                >
                    <UptimeDetails itemId={itemId} />
                </Popover>
            )}
        </>
    );
};
