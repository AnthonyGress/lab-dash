import { Box, Grid2 as Grid, Typography, useMediaQuery } from '@mui/material';
import { useCallback, useMemo } from 'react';

import { DashApi } from '../../../../api/dash-api';
import { styles } from '../../../../theme/styles';
import { theme } from '../../../../theme/theme';
import { getIconPath } from '../../../../utils/utils';
import { PopupManager } from '../../../modals/PopupManager';

type Props = {
    url?: string;
    name: string;
    iconName: string;
    showLabel?: boolean;
    editMode?: boolean;
    config?: any;
    isPreview?: boolean;
}

export const AppShortcut = ({ url, name, iconName, showLabel, editMode, config, isPreview }: Props) => {
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const isWolShortcut = config?.isWol === true;

    // Calculate font size based on name length
    const fontSize = useMemo(() => {
        if (!name) return isMobile ? '0.8rem' : '0.9rem';

        // Adjust font size based on text length - reduced all sizes to prevent overlap with status indicator
        if (name.length > 20) return isMobile ? '0.55rem' : '0.65rem';
        if (name.length > 15) return isMobile ? '0.65rem' : '0.75rem';
        if (name.length > 10) return isMobile ? '0.75rem' : '0.85rem';

        return isMobile ? '0.8rem' : '0.9rem';
    }, [name, isMobile]);

    // The icon grows and shrinks with the cell it is in (the widget container is the query container)
    const iconSize = `clamp(24px, min(60cqw, ${showLabel ? 48 : 64}cqh), 96px)`;

    const handleWakeOnLan = useCallback(async (e: React.MouseEvent) => {
        e.preventDefault();

        if (!isWolShortcut || !config?.macAddress) {
            PopupManager.failure('Invalid Wake-on-LAN configuration');
            return;
        }

        try {
            // Prepare payload
            const payload: any = { mac: config.macAddress };
            if (config.broadcastAddress) payload.ip = config.broadcastAddress;
            if (config.port) payload.port = parseInt(config.port, 10);

            // Send WOL request
            await DashApi.sendWakeOnLan(payload);

            // Show success message
            PopupManager.success(`Wake-on-LAN packet sent to ${config.macAddress}`);
        } catch (error) {
            console.error('Error sending Wake-on-LAN packet:', error);
            PopupManager.failure('Failed to send Wake-on-LAN packet');
        }
    }, [config, isWolShortcut]);

    const shortcutContent = (
        <Box sx={{
            width: '100%',
            ...styles.vcenter,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            position: 'relative'
        }}>
            <Box sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                flexShrink: 0,
                position: 'relative'
            }}>
                <Box
                    sx={{
                        width: iconSize,
                        height: iconSize,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        position: 'relative'
                    }}
                >
                    <img
                        src={getIconPath(iconName)}
                        alt={name}
                        style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'contain',
                            position: 'absolute'
                        }}
                        crossOrigin='anonymous'
                        draggable='false'
                    />
                </Box>
            </Box>

            <Box sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '100%',
                visibility: showLabel ? 'visible' : 'hidden',
                px: 1
            }}>
                {showLabel && (
                    <Typography
                        align='center'
                        fontSize={fontSize}
                        sx={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            display: '-webkit-box',
                            WebkitLineClamp: 1,
                            WebkitBoxOrient: 'vertical',
                            wordBreak: 'break-word',
                            width: '80%',
                            lineHeight: 1.2,
                            mt: 0.75
                        }}
                    >
                        {name}
                    </Typography>
                )}
            </Box>
        </Box>
    );

    // Every variant fills its cell, so the icon is centred in it the same way in and out of edit mode
    return (
        <>
            {editMode ? (
                <Box sx={{ ...styles.center, width: '100%', height: '100%' }} className='scale'>
                    {shortcutContent}
                </Box>
            ) : isPreview ? (
                <Box sx={{ ...styles.center, width: '100%', height: '100%' }} className='scale'>
                    {shortcutContent}
                </Box>
            ) : isWolShortcut ? (
                <a href='#' onClick={handleWakeOnLan} style={{ width: '100%', height: '100%' }}>
                    <Box sx={{ ...styles.center, width: '100%', height: '100%' }} className='scale'>
                        {shortcutContent}
                    </Box>
                </a>
            ) : !url && config?.healthUrl ? (
                <Box sx={{ ...styles.center, width: '100%', height: '100%' }} className='scale'>
                    {shortcutContent}
                </Box>
            ) : (
                <a href={url} rel='noopener noreferrer' target='_blank' style={{ width: '100%', height: '100%' }}>
                    <Box sx={{ ...styles.center, width: '100%', height: '100%' }} className='scale'>
                        {shortcutContent}
                    </Box>
                </a>
            )}
        </>
    );
};
