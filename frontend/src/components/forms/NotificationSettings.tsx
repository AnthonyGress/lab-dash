import { Alert, Box, Button, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { SelectElement } from 'react-hook-form-mui';

import { disablePush, enablePush, getPushSupport, isPushEnabled, PushSupport, sendTestPush } from '../../notifications/push';
import { ToastManager } from '../toast/ToastManager';

const INTERVALS = [
    { id: 10, label: 'Every 10 seconds' },
    { id: 20, label: 'Every 20 seconds' },
    { id: 30, label: 'Every 30 seconds' },
    { id: 60, label: 'Every minute' },
    { id: 120, label: 'Every 2 minutes' },
    { id: 300, label: 'Every 5 minutes' },
    { id: 600, label: 'Every 10 minutes' }
];

const RETRIES = [
    { id: 0, label: 'None: down at the first failed check' },
    { id: 1, label: '1 more check' },
    { id: 2, label: '2 more checks' },
    { id: 3, label: '3 more checks' },
    { id: 5, label: '5 more checks' }
];

/** The choices, plus a value saved by hand in the config file that is not among them. */
const withSaved = (options: Array<{ id: number; label: string }>, saved: number, unit: string) => (
    options.some(option => option.id === saved) ? options : [...options, { id: saved, label: `${saved} ${unit}` }]
);

const UNAVAILABLE: Record<Exclude<PushSupport, 'supported'>, string> = {
    insecure: 'Notifications need HTTPS. This page is served over plain HTTP, where browsers do not allow them. Open Lab Dash through an https:// address to turn them on. Status dots, uptime history and alerts inside the dashboard work either way.',
    'ios-needs-install': 'On an iPhone or iPad, notifications only work for an app on the Home Screen. Tap Share, then "Add to Home Screen", and open Lab Dash from there.',
    denied: 'Notifications are blocked for this site. Allow them in your browser\'s settings for this site, then reload the page.',
    unsupported: 'This browser cannot receive push notifications.'
};

type Props = {
    /** The values the form currently holds, so a hand-edited one still shows */
    monitorInterval: number;
    monitorRetries: number;
};

/** The Notifications tab of the settings: this device's subscription, and how services are checked. */
export const NotificationSettings = ({ monitorInterval, monitorRetries }: Props) => {
    const [support, setSupport] = useState<PushSupport>(getPushSupport);
    // null while the browser is asked whether this device is subscribed
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let active = true;
        isPushEnabled()
            .then(isEnabled => active && setEnabled(isEnabled))
            .catch(() => active && setEnabled(false));
        return () => {
            active = false;
        };
    }, []);

    const run = async (action: () => Promise<void>, done: string): Promise<void> => {
        setBusy(true);
        try {
            await action();
            ToastManager.success(done);
        } catch (error) {
            ToastManager.error((error as Error)?.message || 'Something went wrong');
        } finally {
            setSupport(getPushSupport());
            setEnabled(await isPushEnabled().catch(() => false));
            setBusy(false);
        }
    };

    const selectSx = {
        '& .MuiOutlinedInput-root': {
            color: 'white',
            '& fieldset': { borderColor: 'white' },
            '&:hover fieldset': { borderColor: 'primary.main' },
            '&.Mui-focused fieldset': { borderColor: 'primary.main' },
        },
        '.MuiSvgIcon-root ': { fill: 'white' },
        width: '95%'
    };
    // The list of choices opens outside this tab, so it is told its text colour itself
    const selectSlotProps = { select: { MenuProps: { slotProps: { paper: { sx: { color: 'white' } } } } } };
    const labelSx = { alignSelf: 'center', fontSize: { xs: '0.875rem', sm: '1rem' } };

    return (
        // Every text on this tab is white; the pieces below inherit it
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, color: 'white' }}>
            <Typography variant='h6'>Notifications</Typography>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography variant='subtitle1' sx={{ fontWeight: 600 }}>This device</Typography>

                {support !== 'supported' ? (
                    <Alert
                        variant='filled'
                        severity={support === 'unsupported' ? 'info' : 'warning'}
                        sx={{ color: 'white', '& .MuiAlert-icon': { color: 'white' } }}
                    >
                        {UNAVAILABLE[support]}
                    </Alert>
                ) : (
                    <>
                        <Typography variant='body2'>
                            {enabled
                                ? 'This device is told when a service you follow goes down or comes back, even while Lab Dash is closed.'
                                : 'Get a notification on this device when a service you follow goes down or comes back, even while Lab Dash is closed.'}
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
                            {enabled ? (
                                <>
                                    <Button
                                        variant='contained'
                                        disabled={busy}
                                        onClick={() => run(sendTestPush, 'Test notification sent')}
                                    >
                                        Send Test Notification
                                    </Button>
                                    <Button
                                        variant='outlined'
                                        disabled={busy}
                                        onClick={() => run(disablePush, 'Notifications turned off on this device')}
                                        sx={{ color: 'white', borderColor: 'white' }}
                                    >
                                        Turn Off on This Device
                                    </Button>
                                </>
                            ) : (
                                <Button
                                    variant='contained'
                                    disabled={busy || enabled === null}
                                    onClick={() => run(enablePush, 'Notifications turned on for this device')}
                                >
                                    Turn On Notifications
                                </Button>
                            )}
                        </Box>
                    </>
                )}

                <Typography variant='body2'>
                    To follow a service, edit its shortcut and tick &quot;Notify on Status Change&quot;.
                </Typography>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography variant='subtitle1' sx={{ fontWeight: 600 }}>Monitoring</Typography>
                <Typography variant='body2'>
                    Every shortcut with a health check is checked around the clock, whether or not the dashboard is open.
                </Typography>
                <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '120px 1fr', sm: '180px 1fr' },
                    gap: { xs: 1, sm: 2 },
                    alignItems: 'center'
                }}>
                    <Typography variant='body1' sx={labelSx}>Check Services</Typography>
                    <Box>
                        <SelectElement
                            name='monitorInterval'
                            options={withSaved(INTERVALS, monitorInterval, 'seconds')}
                            valueKey='id'
                            labelKey='label'
                            sx={selectSx}
                            slotProps={selectSlotProps}
                        />
                    </Box>

                    <Typography variant='body1' sx={labelSx}>Check Again Before Down</Typography>
                    <Box>
                        <SelectElement
                            name='monitorRetries'
                            options={withSaved(RETRIES, monitorRetries, 'more checks')}
                            valueKey='id'
                            labelKey='label'
                            sx={selectSx}
                            slotProps={selectSlotProps}
                        />
                    </Box>
                </Box>
                <Typography variant='body2'>
                    A service that stops answering is checked again every 10 seconds, and only counts as down, and notifies, when those checks fail too.
                </Typography>
            </Box>
        </Box>
    );
};
