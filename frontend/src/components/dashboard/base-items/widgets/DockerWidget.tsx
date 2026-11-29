import { PlayArrow, RestartAlt, Stop } from '@mui/icons-material';
import { Box, Button, CardContent, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import React, { useCallback, useState } from 'react';

import { PopupManager } from '../../../../components/modals/PopupManager';
import { ToastManager } from '../../../../components/toast/ToastManager';
import { BACKEND_URL } from '../../../../constants/constants';
import { useAppContext } from '../../../../context/useAppContext';
import { useLiveData } from '../../../../hooks/useLiveData';
import { realtime } from '../../../../realtime/socket';
import { theme } from '../../../../theme/theme';

type DockerContainer = {
    id: string;
    name: string;
    /** Docker's state: created, running, paused, restarting, exited, removing or dead */
    state: string;
    /** Docker's own wording, e.g. "Up 2 hours" */
    status: string;
    /** The container Lab Dash itself runs in */
    self?: boolean;
};

type Snapshot = { containers: DockerContainer[] };
type Action = 'start' | 'stop' | 'restart';

// A stop waits for the container's grace period and a restart is a stop plus a start,
// so these take far longer than other calls. The server gives up first, at two minutes.
const ACTION_TIMEOUT_MS = 150_000;

const UP_STATES = new Set(['running', 'paused', 'restarting']);

const stateColor = (state: string): string => {
    if (state === 'running') return theme.palette.success.main;
    if (state === 'paused' || state === 'restarting' || state === 'removing') return theme.palette.warning.main;
    if (state === 'dead') return theme.palette.error.main;
    return 'rgba(255,255,255,0.4)';
};

const Centered = ({ children }: { children: React.ReactNode }) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', flexGrow: 1, gap: 2, px: 1 }}>
        {children}
    </Box>
);

type RowProps = {
    container: DockerContainer;
    busy: boolean;
    showActions: boolean;
    onAction: (action: Action, container: DockerContainer) => void;
};

const ContainerRow = ({ container, busy, showActions, onAction }: RowProps) => {
    const button = (action: Action, label: string, icon: React.ReactNode) => (
        <Tooltip title={label}>
            <IconButton
                size='small'
                aria-label={`${label} ${container.name}`}
                onClick={() => onAction(action, container)}
                sx={{ color: 'white', p: 0.5 }}
            >
                {icon}
            </IconButton>
        </Tooltip>
    );

    return (
        <Box sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            py: 0.75,
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            '&:last-of-type': { borderBottom: 'none' }
        }}>
            <Tooltip title={container.state}>
                <Box
                    role='img'
                    aria-label={container.state}
                    sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, backgroundColor: stateColor(container.state) }}
                />
            </Tooltip>
            <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Typography variant='body2' noWrap sx={{ color: 'white' }}>
                    {container.name}
                </Typography>
                <Typography variant='caption' noWrap sx={{ display: 'block', color: 'rgba(255,255,255,0.6)' }}>
                    {container.status || container.state}{container.self && ' · this dashboard'}
                </Typography>
            </Box>
            {showActions && (
                <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    {busy ? (
                        <CircularProgress size={20} sx={{ m: 0.5 }} />
                    ) : UP_STATES.has(container.state) ? (
                        <>
                            {button('restart', 'Restart', <RestartAlt fontSize='small' />)}
                            {/* Stopped from here, the dashboard could not be started again from here */}
                            {!container.self && button('stop', 'Stop', <Stop fontSize='small' />)}
                        </>
                    ) : (
                        button('start', 'Start', <PlayArrow fontSize='small' />)
                    )}
                </Box>
            )}
        </Box>
    );
};

/**
 * Lists the containers of the Docker daemon the server can reach, with buttons to
 * start, stop and restart them. For administrators only: the server sends the list
 * to nobody else, so nobody else subscribes.
 */
export const DockerWidget = ({ id }: { id?: string }) => {
    const { isAdmin, editMode } = useAppContext();
    const { data, error, loading } = useLiveData<Snapshot>('docker.containers', id, isAdmin);
    const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

    const run = useCallback(async (action: Action, container: DockerContainer) => {
        setBusy(ids => new Set(ids).add(container.id));
        try {
            // The server pushes the updated list as soon as Docker is done
            await realtime.call(`docker.${action}`, id, { id: container.id }, { timeoutMs: ACTION_TIMEOUT_MS });
        } catch (actionError) {
            ToastManager.error((actionError as Error).message || 'Request failed');
        } finally {
            setBusy(ids => {
                const rest = new Set(ids);
                rest.delete(container.id);
                return rest;
            });
        }
    }, [id]);

    const handleAction = useCallback((action: Action, container: DockerContainer) => {
        if (action === 'start') {
            run(action, container);
            return;
        }

        PopupManager.confirmation({
            title: `${action === 'stop' ? 'Stop' : 'Restart'} ${container.name}?`,
            text: container.self
                ? 'Lab Dash runs in this container. The dashboard will be unavailable until it is back up.'
                : undefined,
            confirmText: action === 'stop' ? 'Yes, Stop' : 'Yes, Restart',
            confirmAction: () => run(action, container)
        });
    }, [run]);

    const containers = data?.containers;

    const content = () => {
        if (!isAdmin) {
            return (
                <Centered>
                    <Typography variant='body2' align='center' sx={{ color: 'white' }}>
                        Docker containers are shown to administrators only
                    </Typography>
                </Centered>
            );
        }

        if (!containers) {
            return (
                <Centered>
                    {error && (
                        <Typography variant='body2' align='center' sx={{ color: 'white' }}>
                            {error}
                        </Typography>
                    )}
                    {loading ? <CircularProgress size={24} /> : (
                        <Button variant='contained' color='primary' onClick={realtime.reconnect}>
                            Retry
                        </Button>
                    )}
                </Centered>
            );
        }

        return (
            <>
                {error && (
                    // The list below is the last one received; say that it may be out of date
                    <Typography variant='caption' sx={{ color: theme.palette.warning.main, mb: 0.5 }}>
                        {error}
                    </Typography>
                )}
                <Box sx={{
                    px: 1.5,
                    overflowY: 'auto',
                    flex: '1 1 0',
                    minHeight: 0,
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(0,0,0,0.1)',
                    '&::-webkit-scrollbar': { width: '4px' },
                    '&::-webkit-scrollbar-track': { background: 'rgba(255,255,255,0.05)' },
                    '&::-webkit-scrollbar-thumb': { background: 'rgba(255,255,255,0.2)', borderRadius: '2px' }
                }}>
                    {containers.length > 0 ? containers.map(container => (
                        <ContainerRow
                            key={container.id}
                            container={container}
                            busy={busy.has(container.id)}
                            showActions={!editMode}
                            onAction={handleAction}
                        />
                    )) : (
                        <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: 'rgba(255,255,255,0.5)', fontSize: '0.85rem' }}>
                            No containers
                        </Box>
                    )}
                </Box>
            </>
        );
    };

    return (
        <CardContent sx={{ height: '100%', padding: 2, maxWidth: '100%', width: '100%', minHeight: 0, boxSizing: 'border-box' }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', color: 'white' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                    <img
                        src={`${BACKEND_URL}/icons/docker.svg`}
                        alt='Docker logo'
                        style={{ width: '24px', height: '24px', marginRight: '8px' }}
                    />
                    <Typography variant='h6' sx={{ color: 'white' }}>
                        Docker
                    </Typography>
                </Box>
                {content()}
            </Box>
        </CardContent>
    );
};
