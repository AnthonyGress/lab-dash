import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderInForm } from './form-host';
import { adminContext, emptyConfig, renderWithProviders } from './render';
import { setLive } from './widgets-helpers';
import { StatusIndicator } from '../../src/components/dashboard/base-items/widgets/StatusIndicator';
import { UptimeWidget } from '../../src/components/dashboard/base-items/widgets/UptimeWidget';
import { AppShortcutConfig } from '../../src/components/forms/configs/AppShortcutConfig';
import { WidgetConfig } from '../../src/components/forms/configs/WidgetConfig';
import { NotificationSettings } from '../../src/components/forms/NotificationSettings';
import { SettingsForm } from '../../src/components/forms/SettingsForm';
import { ServiceAlerts } from '../../src/components/ServiceAlerts';
import { ToastManager } from '../../src/components/toast/ToastManager';
import { HeartbeatBar } from '../../src/components/uptime/HeartbeatBar';
import { disablePush, enablePush, getPushSupport, isPushEnabled, sendTestPush } from '../../src/notifications/push';
import { realtime } from '../../src/realtime/socket';
import { DashboardItem, GridBreakpoint, GridRect, ITEM_TYPE } from '../../src/types';
import { Beat, ServiceAlert, UptimeRow } from '../../src/types/uptime';

vi.mock('../../src/notifications/push', () => ({
    getPushSupport: vi.fn(() => 'supported'),
    isPushEnabled: vi.fn(async () => false),
    enablePush: vi.fn(async () => undefined),
    disablePush: vi.fn(async () => undefined),
    sendTestPush: vi.fn(async () => undefined),
    syncPushSubscription: vi.fn(async () => undefined)
}));

const NOW = Date.now();
const beats = (...results: Array<0 | 1 | 2>): Beat[] => results.map((result, index) => [NOW - (results.length - index) * 30_000, result, 20 + index]);

const row = (id: string, status: UptimeRow['status'], extra: Partial<UptimeRow> = {}): UptimeRow => ({
    id,
    itemIds: [id],
    label: id,
    status,
    since: NOW - 120_000,
    latencyMs: 23,
    uptime24h: 99.5,
    uptime30d: 99.9,
    beats: beats(1, 1, status === 'online' ? 1 : status === 'pending' ? 2 : 0),
    notify: false,
    ...extra
});

describe('status dot', () => {
    it('turns amber while a service that stopped answering is checked again', () => {
        setLive('service.health', 'svc-pending', { data: { status: 'pending', since: NOW } });

        renderWithProviders(<StatusIndicator itemId='svc-pending' url='http://nas.local' />);

        expect(screen.getByRole('button', { name: 'Status: Not responding. Show uptime' })).toBeTruthy();
        expect(screen.queryByTestId('KeyboardArrowUpIcon')).toBeNull();
        expect(screen.queryByTestId('KeyboardArrowDownIcon')).toBeNull();
    });

    it('opens the history of the service, and only watches it while open', async () => {
        setLive('service.health', 'svc', { data: { status: 'online', since: NOW - 3 * 86_400_000 } });
        setLive('service.uptime', 'svc', {
            data: { status: 'online', since: NOW - 3 * 86_400_000, latencyMs: 23, uptime24h: 99.5, uptime30d: 100, beats: beats(1, 0, 1) }
        });
        vi.mocked(realtime.watch).mockClear();

        renderWithProviders(<StatusIndicator itemId='svc' url='http://plex.local' />);
        expect(realtime.watch).not.toHaveBeenCalledWith('service.uptime', 'svc', expect.any(Function));

        fireEvent.click(screen.getByRole('button', { name: /Show uptime/ }));

        expect(await screen.findByText(/^Online for 3d/)).toBeTruthy();
        expect(realtime.watch).toHaveBeenCalledWith('service.uptime', 'svc', expect.any(Function));
        expect(screen.getByText('99.5%')).toBeTruthy();
        expect(screen.getByText('100%')).toBeTruthy();
        expect(screen.getByText('23 ms')).toBeTruthy();
        expect(screen.getByRole('img', { name: 'Last 3 checks: 2 answered' })).toBeTruthy();
    });

    it('does not follow the shortcut underneath when pressed', () => {
        setLive('service.health', 'svc-link', { data: { status: 'online', since: NOW } });
        const onShortcutClick = vi.fn();

        renderWithProviders(
            <div onClick={onShortcutClick}><StatusIndicator itemId='svc-link' url='http://plex.local' /></div>
        );
        fireEvent.click(screen.getByRole('button', { name: /Show uptime/ }));

        expect(onShortcutClick).not.toHaveBeenCalled();
    });

    it('only shows the state while the dashboard is being arranged', () => {
        setLive('service.health', 'svc-edit', { data: { status: 'offline', since: NOW } });

        renderWithProviders(<StatusIndicator itemId='svc-edit' url='http://plex.local' editMode />);

        expect(screen.queryByRole('button')).toBeNull();
        fireEvent.click(screen.getByLabelText('Status: Offline'));
        expect(screen.queryByText(/^Offline for/)).toBeNull();
    });
});

describe('HeartbeatBar', () => {
    it('draws the newest checks on the right and leaves the rest empty', () => {
        renderWithProviders(<HeartbeatBar beats={beats(1, 2, 0)} slots={5} />);

        const bars = Array.from(screen.getByRole('img', { name: 'Last 3 checks: 1 answered' }).children);
        expect(bars.map(bar => bar.getAttribute('data-result'))).toEqual(['none', 'none', 'online', 'pending', 'offline']);
        expect(bars[2].getAttribute('title')).toMatch(/answered in 20 ms$/);
        expect(bars[4].getAttribute('title')).toMatch(/offline$/);
    });

    it('drops checks that no longer fit', () => {
        renderWithProviders(<HeartbeatBar beats={beats(0, 1, 1, 1)} slots={3} />);

        expect(screen.getByRole('img', { name: 'Last 3 checks: 3 answered' }).children).toHaveLength(3);
    });
});

const shortcut = (id: string, rects: Partial<Record<GridBreakpoint, GridRect>>): DashboardItem => ({
    id, label: id, type: ITEM_TYPE.APP_SHORTCUT, grid: { rects }
});
const cell = (x: number, y: number): GridRect => ({ x, y, w: 4, h: 4 });
const listed = () => screen.getAllByTestId('uptime-row').map(node => node.textContent);

describe('UptimeWidget', () => {
    // Every service of these tests is on the dashboard, in the order of its name
    const everyone = (...ids: string[]) => ({
        dashboardLayout: ids.map((id, index) => shortcut(id, { lg: cell(index * 4, 0), xs: cell(0, index * 4) }))
    });

    it('shows placeholders until the first list arrives', () => {
        renderWithProviders(<UptimeWidget id='uptime-loading' config={{ displayName: 'Services' }} />);

        expect(screen.getByText('Services')).toBeTruthy();
        expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
        expect(realtime.watch).toHaveBeenCalledWith('uptime.overview', 'uptime-loading', expect.any(Function));
    });

    it('lists the services with whatever is down first when asked', () => {
        setLive('uptime.overview', 'uptime', {
            data: [row('Plex', 'online'), row('NAS', 'offline', { notify: true }), row('Pi-hole', 'pending'), row('Sonarr', 'online', { uptime24h: 100 })]
        });

        renderWithProviders(<UptimeWidget id='uptime' config={{ sort: 'status' }} />, {
            context: everyone('Plex', 'NAS', 'Pi-hole', 'Sonarr')
        });

        expect(screen.getByText('Uptime')).toBeTruthy();
        expect(screen.getByText('3 of 4 up')).toBeTruthy();
        const rows = screen.getAllByTestId('uptime-row');
        expect(rows.map(shown => shown.textContent)).toEqual([
            expect.stringMatching(/^NASDown/),
            expect.stringMatching(/^Pi-hole99.5%/),
            expect.stringMatching(/^Plex23 ms99.5%/),
            expect.stringMatching(/^Sonarr23 ms100%/)
        ]);
        // Only the service the owner follows carries the bell
        expect(screen.getAllByTestId('NotificationsActiveIcon')).toHaveLength(1);
        expect(screen.getAllByRole('img', { name: /^Last 3 checks/ })).toHaveLength(4);
    });

    it('leaves out the title and the response time when asked', () => {
        setLive('uptime.overview', 'uptime-plain', { data: [row('Plex', 'online')] });

        renderWithProviders(<UptimeWidget id='uptime-plain' config={{ showLabel: false, showResponseTime: false }} />, {
            context: everyone('Plex')
        });

        expect(screen.queryByText('Uptime')).toBeNull();
        expect(screen.queryByText('23 ms')).toBeNull();
        expect(screen.getByText('99.5%')).toBeTruthy();
    });

    it('says what to do when nothing is checked yet, and shows an error it is sent', () => {
        setLive('uptime.overview', 'uptime-empty', { data: [] });
        setLive('uptime.overview', 'uptime-error', { error: 'Item not found' });

        const { rerender } = renderWithProviders(<UptimeWidget id='uptime-empty' />);
        expect(screen.getByText(/No services on this dashboard are checked yet/)).toBeTruthy();
        expect(screen.getByText('0 of 0 up')).toBeTruthy();

        rerender(<UptimeWidget id='uptime-error' />);
        expect(screen.getByText('Item not found')).toBeTruthy();
    });

    it('lists the services in the order of the dashboard by default', () => {
        setLive('uptime.overview', 'uptime-order', {
            data: [row('A', 'online'), row('B', 'offline'), row('C', 'online')]
        });

        renderWithProviders(<UptimeWidget id='uptime-order' />, {
            context: { dashboardLayout: [shortcut('C', { lg: cell(0, 0) }), shortcut('A', { lg: cell(4, 0) }), shortcut('B', { lg: cell(0, 8) })] }
        });

        expect(listed()).toEqual([expect.stringMatching(/^C/), expect.stringMatching(/^A/), expect.stringMatching(/^BDown/)]);
        expect(screen.getByText('2 of 3 up')).toBeTruthy();
    });

    it('lists the services of every page, home first, with the page on screen as it is now', () => {
        setLive('uptime.overview', 'uptime-page', {
            data: [row('Home', 'online'), row('OnPage', 'online'), row('Other', 'online')]
        });
        const page = { id: 'media', name: 'Media', layout: { desktop: [shortcut('OnPage', { lg: cell(0, 0) })], mobile: [] } };
        const other = { id: 'other', name: 'Other', layout: { desktop: [shortcut('Other', { lg: cell(0, 0) })], mobile: [] } };

        renderWithProviders(<UptimeWidget id='uptime-page' />, {
            context: {
                currentPageId: 'media',
                dashboardLayout: [shortcut('OnPage', { lg: cell(0, 0) })],
                config: emptyConfig({ layout: { desktop: [shortcut('Home', { lg: cell(0, 0) })], mobile: [] }, pages: [page, other] })
            }
        });

        // Pages are read after home, and the page on screen counts with its live layout
        expect(listed()).toEqual([expect.stringMatching(/^Home/), expect.stringMatching(/^OnPage/), expect.stringMatching(/^Other/)]);
    });

    it('lists only the mobile services on a small screen', () => {
        setLive('uptime.overview', 'uptime-mobile', {
            data: [row('Desk', 'online'), row('Phone', 'online')]
        });
        const desktopMatchMedia = window.matchMedia;
        window.matchMedia = (query: string) => ({ ...desktopMatchMedia(query), matches: query.includes('max-width') });

        try {
            renderWithProviders(<UptimeWidget id='uptime-mobile' />, {
                context: {
                    dashboardLayout: [shortcut('Phone', { xs: cell(0, 0) })],
                    config: emptyConfig({
                        layout: { desktop: [shortcut('Desk', { lg: cell(0, 0) })], mobile: [shortcut('Phone', { xs: cell(0, 0) })] }
                    })
                }
            });

            expect(listed()).toEqual([expect.stringMatching(/^Phone/)]);
            expect(screen.getByText('1 of 1 up')).toBeTruthy();
        } finally {
            window.matchMedia = desktopMatchMedia;
        }
    });

    const pickSort = (label: RegExp) => {
        fireEvent.click(screen.getByRole('button', { name: 'Sort services' }));
        fireEvent.click(screen.getByRole('menuitem', { name: label }));
    };

    it('saves the order an admin picks, with the other settings of the widget', () => {
        setLive('uptime.overview', 'uptime-sort-admin', { data: [row('Plex', 'online')] });

        const { context } = renderWithProviders(
            <UptimeWidget id='uptime-sort-admin' config={{ displayName: 'Services', sort: 'name' }} />,
            { context: adminContext(everyone('Plex')) }
        );
        pickSort(/^Status/);

        expect(context.updateItem).toHaveBeenCalledWith('uptime-sort-admin', { config: { displayName: 'Services', sort: 'status', sortDirection: 'asc' } });
    });

    it('reorders only the view of a visitor', () => {
        setLive('uptime.overview', 'uptime-sort-visitor', { data: [row('Plex', 'online'), row('NAS', 'offline')] });

        const { context } = renderWithProviders(<UptimeWidget id='uptime-sort-visitor' />, { context: everyone('Plex', 'NAS') });
        expect(listed()).toEqual([expect.stringMatching(/^Plex/), expect.stringMatching(/^NAS/)]);
        pickSort(/^Status/);

        expect(listed()).toEqual([expect.stringMatching(/^NAS/), expect.stringMatching(/^Plex/)]);
        expect(context.updateItem).not.toHaveBeenCalled();
    });

    it('reverses the order when the current one is picked again, and starts ascending on another', () => {
        setLive('uptime.overview', 'uptime-sort-flip', { data: [row('A', 'online'), row('B', 'offline')] });

        renderWithProviders(<UptimeWidget id='uptime-sort-flip' config={{ sort: 'name' }} />, { context: everyone('A', 'B') });
        pickSort(/^Name ?ascending/);
        expect(listed()).toEqual([expect.stringMatching(/^B/), expect.stringMatching(/^A/)]);

        pickSort(/^Name ?descending/);
        expect(listed()).toEqual([expect.stringMatching(/^A/), expect.stringMatching(/^B/)]);

        pickSort(/^Name ?ascending/);
        pickSort(/^Status$/);
        expect(listed()).toEqual([expect.stringMatching(/^B/), expect.stringMatching(/^A/)]);
    });

    it('has no direction for the order of the dashboard', () => {
        const { context } = renderWithProviders(<UptimeWidget id='uptime-sort-dashboard' />, { context: adminContext() });
        pickSort(/^Dashboard order$/);

        expect(context.updateItem).not.toHaveBeenCalled();
    });

    it('puts the sort button in the corner, and left of the edit menu while editing', () => {
        const right = () => getComputedStyle(screen.getByRole('button', { name: 'Sort services' })).right;

        const { unmount } = renderWithProviders(<UptimeWidget id='uptime-corner' />);
        expect(right()).toMatch(/^0(px)?$/);
        unmount();

        renderWithProviders(<UptimeWidget id='uptime-corner' />, { context: adminContext({ editMode: true }) });
        expect(right()).toBe('40px');
    });

    it('is offered when adding a widget, with a name and two toggles', () => {
        renderInForm(form => <WidgetConfig formContext={form} widgetType={ITEM_TYPE.UPTIME_WIDGET} />, {
            defaultValues: { uptimeName: 'Uptime', showLabel: true, showResponseTime: true }
        });

        expect((screen.getByLabelText('Display Name') as HTMLInputElement).value).toBe('Uptime');
        expect((screen.getByRole('checkbox', { name: 'Show Label' }) as HTMLInputElement).checked).toBe(true);
        expect((screen.getByRole('checkbox', { name: 'Show Response Time' }) as HTMLInputElement).checked).toBe(true);
    });
});

describe('ServiceAlerts', () => {
    const alert = (id: string, label: string, status: ServiceAlert['status']): ServiceAlert => ({ id, label, status, at: NOW });

    it('announces what changes while the dashboard is open, once', () => {
        const error = vi.spyOn(ToastManager, 'error').mockImplementation(() => undefined);
        const success = vi.spyOn(ToastManager, 'success').mockImplementation(() => undefined);

        // What happened before the page was opened is not news
        setLive('service.alerts', undefined, { data: [alert('1', 'Old news', 'offline')] });
        const { rerender } = renderWithProviders(<ServiceAlerts />);
        expect(error).not.toHaveBeenCalled();

        setLive('service.alerts', undefined, { data: [alert('1', 'Old news', 'offline'), alert('2', 'Jellyfin', 'offline')] });
        rerender(<ServiceAlerts />);
        expect(error).toHaveBeenCalledWith('Jellyfin is down', expect.any(Number));

        // The same list again, as after a reconnect
        setLive('service.alerts', undefined, { data: [alert('1', 'Old news', 'offline'), alert('2', 'Jellyfin', 'offline')] });
        rerender(<ServiceAlerts />);
        expect(error).toHaveBeenCalledTimes(1);

        setLive('service.alerts', undefined, { data: [alert('3', 'Jellyfin', 'online'), alert('4', 'Sonarr', 'online')] });
        rerender(<ServiceAlerts />);
        expect(success).toHaveBeenCalledWith('2 services are back up: Jellyfin, Sonarr', expect.any(Number));
    });

    it('stays quiet when the first list only arrives after the page opened', () => {
        const error = vi.spyOn(ToastManager, 'error').mockImplementation(() => undefined);
        setLive('service.alerts', undefined, {});

        const { rerender } = renderWithProviders(<ServiceAlerts />);
        setLive('service.alerts', undefined, { data: [alert('9', 'Jellyfin', 'offline')] });
        rerender(<ServiceAlerts />);

        expect(error).not.toHaveBeenCalled();
    });
});

describe('notification settings', () => {
    const renderSettings = () => renderInForm(
        () => <NotificationSettings monitorInterval={30} monitorRetries={2} />,
        { defaultValues: { monitorInterval: 30, monitorRetries: 2 } as never }
    );

    beforeEach(() => {
        vi.mocked(getPushSupport).mockReturnValue('supported');
        vi.mocked(isPushEnabled).mockResolvedValue(false);
        vi.mocked(enablePush).mockResolvedValue(undefined);
        vi.mocked(disablePush).mockResolvedValue(undefined);
        vi.mocked(sendTestPush).mockResolvedValue(undefined);
        vi.spyOn(ToastManager, 'success').mockImplementation(() => undefined);
        vi.spyOn(ToastManager, 'error').mockImplementation(() => undefined);
    });

    it('turns notifications on for this device from a click', async () => {
        renderSettings();
        const turnOn = await screen.findByRole('button', { name: 'Turn On Notifications' });
        await waitFor(() => expect(turnOn.hasAttribute('disabled')).toBe(false));

        vi.mocked(isPushEnabled).mockResolvedValue(true);
        fireEvent.click(turnOn);

        expect(await screen.findByRole('button', { name: 'Send Test Notification' })).toBeTruthy();
        expect(enablePush).toHaveBeenCalledOnce();
        expect(ToastManager.success).toHaveBeenCalledWith('Notifications turned on for this device');
    });

    it('sends a test and turns notifications off on a subscribed device', async () => {
        vi.mocked(isPushEnabled).mockResolvedValue(true);
        renderSettings();

        fireEvent.click(await screen.findByRole('button', { name: 'Send Test Notification' }));
        await waitFor(() => expect(sendTestPush).toHaveBeenCalledOnce());
        await waitFor(() => expect(screen.getByRole('button', { name: 'Turn Off on This Device' }).hasAttribute('disabled')).toBe(false));

        vi.mocked(isPushEnabled).mockResolvedValue(false);
        fireEvent.click(screen.getByRole('button', { name: 'Turn Off on This Device' }));

        expect(await screen.findByRole('button', { name: 'Turn On Notifications' })).toBeTruthy();
        expect(disablePush).toHaveBeenCalledOnce();
    });

    it('shows why it did not work', async () => {
        vi.mocked(enablePush).mockRejectedValue(new Error('Notifications were not allowed.'));
        renderSettings();
        const turnOn = await screen.findByRole('button', { name: 'Turn On Notifications' });
        await waitFor(() => expect(turnOn.hasAttribute('disabled')).toBe(false));

        fireEvent.click(turnOn);

        await waitFor(() => expect(ToastManager.error).toHaveBeenCalledWith('Notifications were not allowed.'));
    });

    it('explains what is missing instead of offering a button that cannot work', () => {
        const cases: Array<[ReturnType<typeof getPushSupport>, RegExp]> = [
            ['insecure', /need HTTPS/],
            ['ios-needs-install', /Add to Home Screen/],
            ['denied', /blocked for this site/],
            ['unsupported', /cannot receive push notifications/]
        ];

        for (const [support, explanation] of cases) {
            vi.mocked(getPushSupport).mockReturnValue(support);
            const { unmount } = renderSettings();

            expect(screen.getByText(explanation)).toBeTruthy();
            expect(screen.queryByRole('button', { name: 'Turn On Notifications' })).toBeNull();
            unmount();
        }
    });

    it('shows how services are checked, including a value set by hand in the config file', () => {
        renderInForm(
            () => <NotificationSettings monitorInterval={45} monitorRetries={2} />,
            { defaultValues: { monitorInterval: 45, monitorRetries: 2 } as never }
        );

        const [interval, retries] = screen.getAllByRole('combobox');
        expect(interval.textContent).toBe('45 seconds');
        expect(retries.textContent).toBe('2 more checks');
    });

    it('saves the check interval with the other settings', async () => {
        const { context } = renderWithProviders(<SettingsForm />, {
            context: adminContext({ config: emptyConfig({ title: 'My Dash', monitoring: { intervalSeconds: 60, retries: 1 } }) })
        });
        const save = screen.getByRole('button', { name: 'Save Changes' });

        fireEvent.click(screen.getByRole('tab', { name: 'Notifications' }));
        const [interval, retries] = await screen.findAllByRole('combobox');
        expect(interval.textContent).toBe('Every minute');
        expect(retries.textContent).toBe('1 more check');
        expect(save.hasAttribute('disabled')).toBe(true);

        fireEvent.mouseDown(interval);
        fireEvent.click(screen.getByRole('option', { name: 'Every 10 seconds' }));
        await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
        fireEvent.click(save);

        await waitFor(() => expect(context.updateConfig).toHaveBeenCalled());
        expect(vi.mocked(context.updateConfig).mock.calls[0][0].monitoring).toEqual({ intervalSeconds: 10, retries: 1 });
        document.querySelectorAll('.swal2-container').forEach((node) => node.remove());
    });
});

describe('following a shortcut', () => {
    const checkbox = (name: string) => screen.queryByRole('checkbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement | null;

    it('offers notifications next to the health check, off unless chosen', () => {
        renderInForm(form => <AppShortcutConfig formContext={form} onCustomIconSelect={() => undefined} />);

        expect(checkbox('Notify on Status Change')?.checked).toBe(false);
    });

    it('does not offer them for a shortcut whose service is not checked', () => {
        renderInForm(form => <AppShortcutConfig formContext={form} onCustomIconSelect={() => undefined} />, {
            defaultValues: { healthCheckType: 'none' }
        });

        expect(checkbox('Notify on Status Change')).toBeNull();
    });
});
