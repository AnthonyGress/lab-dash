import { fireEvent, screen, waitFor } from '@testing-library/react';
import Swal from 'sweetalert2';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { adminContext, renderWithProviders } from './render';
import { setLive } from './widgets-helpers';
import { AdGuardWidget } from '../../src/components/dashboard/base-items/widgets/AdGuardWidget/AdGuardWidget';
import { DelugeWidget } from '../../src/components/dashboard/base-items/widgets/DelugeWidget';
import { DockerWidget } from '../../src/components/dashboard/base-items/widgets/DockerWidget';
import { DownloadClientWidget } from '../../src/components/dashboard/base-items/widgets/DownloadClientWidget';
import { LiveDownloadClientWidget } from '../../src/components/dashboard/base-items/widgets/LiveDownloadClientWidget';
import { LiveQueueWidget } from '../../src/components/dashboard/base-items/widgets/LiveQueueWidget';
import { MediaRequestManagerWidget } from '../../src/components/dashboard/base-items/widgets/MediaRequestManagerWidget';
import { MediaServerWidget } from '../../src/components/dashboard/base-items/widgets/MediaServerWidget/MediaServerWidget';
import { NzbgetWidget } from '../../src/components/dashboard/base-items/widgets/NzbgetWidget';
import { PiholeWidget } from '../../src/components/dashboard/base-items/widgets/PiholeWidget/PiholeWidget';
import { QBittorrentWidget } from '../../src/components/dashboard/base-items/widgets/QBittorrentWidget';
import { QueueManagementWidget } from '../../src/components/dashboard/base-items/widgets/QueueManagementWidget';
import { RadarrWidget } from '../../src/components/dashboard/base-items/widgets/RadarrWidget';
import { SabnzbdWidget } from '../../src/components/dashboard/base-items/widgets/SabnzbdWidget';
import { SonarrWidget } from '../../src/components/dashboard/base-items/widgets/SonarrWidget';
import { TransmissionWidget } from '../../src/components/dashboard/base-items/widgets/TransmissionWidget';
import { ToastInitializer } from '../../src/components/toast/ToastInitializer';
import { realtime } from '../../src/realtime/socket';

const downloadSnapshot = (name: string, state = 'downloading') => ({
    stats: { dl_info_speed: 1048576, dl_info_data: 5368709120, up_info_speed: 0, up_info_data: 0, torrents: { total: 1, downloading: 1, seeding: 0, completed: 0, paused: 0 } },
    torrents: [{ hash: 'abc', name, state, progress: 0.5, size: 2147483648, dlspeed: 524288, upspeed: 0, eta: 3600 }]
});

describe('download client widgets', () => {
    it('shows that it is connecting until the server has logged in', () => {
        renderWithProviders(<QBittorrentWidget id='dl-connecting' config={{ host: 'nas', showLabel: true }} />);

        expect(screen.getByText('qBittorrent')).toBeTruthy();
        expect(screen.getByText('Connecting...')).toBeTruthy();
        expect(screen.getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByText('Retry')).toBeNull();
    });

    it('lists the downloads with their speed and progress', () => {
        setLive('download.client', 'dl-data', { data: downloadSnapshot('Ubuntu 24.04 ISO') });
        renderWithProviders(<QBittorrentWidget id='dl-data' config={{ host: 'nas' }} />);

        expect(screen.getByText('Ubuntu 24.04 ISO')).toBeTruthy();
        expect(screen.getByText('Active (1)')).toBeTruthy();
        expect(screen.getByText('ETA: 1h 0m')).toBeTruthy();
        expect(screen.getByText('50.0% / 2 GB')).toBeTruthy();
        expect(screen.getByText('512 KB/s')).toBeTruthy();
        expect(screen.getByText('1 MB/s')).toBeTruthy();
        expect(screen.getByText('5 GB')).toBeTruthy();
        expect(screen.queryByTestId('MoreVertIcon')).toBeNull();
    });

    it('shows the error from the server with a retry button', () => {
        setLive('download.client', 'dl-error', { error: 'qBittorrent is unreachable' });
        renderWithProviders(<QBittorrentWidget id='dl-error' config={{ host: 'nas' }} />);

        expect(screen.getByText('qBittorrent is unreachable')).toBeTruthy();
        fireEvent.click(screen.getByText('Retry'));
        expect(realtime.reconnect).toHaveBeenCalled();
    });

    it('lets an administrator stop a download from its menu', async () => {
        setLive('download.client', 'dl-admin', { data: downloadSnapshot('Big file') });
        renderWithProviders(<QBittorrentWidget id='dl-admin' config={{ host: 'nas' }} />, { context: adminContext() });

        fireEvent.click(screen.getByTestId('MoreVertIcon'));
        expect(screen.getByText('Remove')).toBeTruthy();
        fireEvent.click(screen.getByText('Stop'));

        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('download.pause', 'dl-admin', { id: 'abc' }));
    });

    it('uses pause and resume wording for Deluge and SABnzbd', () => {
        setLive('download.client', 'dl-deluge', { data: downloadSnapshot('Paused torrent', 'pausedDL') });
        setLive('download.client', 'dl-sab', { data: downloadSnapshot('Paused nzb', 'paused') });
        renderWithProviders(
            <>
                <DelugeWidget id='dl-deluge' config={{ showLabel: true }} />
                <SabnzbdWidget id='dl-sab' config={{ showLabel: true }} />
            </>,
            { context: adminContext() }
        );

        expect(screen.getByText('Deluge')).toBeTruthy();
        expect(screen.getByText('SABnzbd')).toBeTruthy();
        expect(screen.getByText('This month:')).toBeTruthy();
        expect(screen.getAllByText('Paused')).toHaveLength(2);

        fireEvent.click(screen.getAllByTestId('MoreVertIcon')[1]);
        expect(screen.getByText('Resume')).toBeTruthy();
    });

    it('renders the remaining client wrappers with their names', () => {
        setLive('download.client', 'dl-tr', { data: { ...downloadSnapshot('Linux'), torrents: [] } });
        renderWithProviders(
            <>
                <TransmissionWidget id='dl-tr' config={{ showLabel: true }} />
                <NzbgetWidget id='dl-nzb' config={{ showLabel: true }} />
                <LiveDownloadClientWidget clientName='Custom' defaultPort='1' id='dl-custom' config={{ showLabel: true }} />
            </>
        );

        expect(screen.getByAltText('Transmission')).toBeTruthy();
        expect(screen.getByText('No active items')).toBeTruthy();
        expect(screen.getByAltText('NZBGet')).toBeTruthy();
        expect(screen.getByText('Custom')).toBeTruthy();
    });

    it('offers a retry when the client rejects the login', () => {
        const handleLogin = vi.fn();
        renderWithProviders(
            <DownloadClientWidget clientName='qBittorrent' isLoading={false} isAuthenticated={false} authError='' stats={null} torrents={[]}
                loginCredentials={{ host: 'nas', port: '8080', ssl: false }} handleInputChange={vi.fn()} handleLogin={handleLogin} />
        );

        expect(screen.getByText('Authentication failed')).toBeTruthy();
        fireEvent.click(screen.getByText('Retry'));
        expect(handleLogin).toHaveBeenCalledTimes(1);
    });
});

const queueSnapshot = {
    queue: [{ id: 7, hash: 'h7', name: 'Severance S02E01', state: 'downloading', progress: 0.25, size: 1073741824, eta: 90, protocol: 'torrent', downloadClient: 'qBittorrent', indexer: 'Idx' }],
    statistics: { totalItems: 42, monitoredItems: 40 }
};

describe('Sonarr and Radarr queue widgets', () => {
    it('asks for the missing configuration', () => {
        renderWithProviders(
            <>
                <SonarrWidget id='arr-unconfigured' config={{ showLabel: true }} />
                <LiveQueueWidget serviceName='Lidarr' defaultPort='8686' id='arr-custom' config={{ host: 'lidarr', showLabel: true }} />
            </>
        );

        expect(screen.getByText('Sonarr')).toBeTruthy();
        expect(screen.getByText('Lidarr')).toBeTruthy();
        expect(screen.getAllByText('Configuration Error')).toHaveLength(2);
        expect(screen.getAllByText('Missing required configuration. Please configure host and API key.')).toHaveLength(2);
    });

    it('shows the queue and the library counts', () => {
        setLive('arr.queue', 'arr-data', { data: queueSnapshot });
        renderWithProviders(<SonarrWidget id='arr-data' config={{ host: 'sonarr', _hasApiKey: true }} />);

        expect(screen.getByText('Queue (1)')).toBeTruthy();
        expect(screen.getByText('Severance S02E01')).toBeTruthy();
        expect(screen.getByText('ETA: 1m 30s')).toBeTruthy();
        expect(screen.getByText('25% / 1 GB')).toBeTruthy();
        expect(screen.getByText('TORRENT')).toBeTruthy();
        expect(screen.getByText('Total TV Shows:')).toBeTruthy();
        expect(screen.getByText('42')).toBeTruthy();
        expect(screen.getByText('40')).toBeTruthy();
        expect(screen.queryByTestId('MoreVertIcon')).toBeNull();
    });

    it('shows the error from the server', () => {
        setLive('arr.queue', 'arr-error', { error: 'Sonarr is unreachable' });
        renderWithProviders(<SonarrWidget id='arr-error' config={{ host: 'sonarr', _hasApiKey: true }} />);

        expect(screen.getByText('Configuration Error')).toBeTruthy();
        expect(screen.getByText('Sonarr is unreachable')).toBeTruthy();
    });

    it('gives an administrator the removal menu', () => {
        setLive('arr.queue', 'arr-admin', { data: queueSnapshot });
        renderWithProviders(<RadarrWidget id='arr-admin' config={{ host: 'radarr', _hasApiKey: true }} />, { context: adminContext() });

        expect(screen.getByText('Total Movies:')).toBeTruthy();
        fireEvent.click(screen.getByTestId('MoreVertIcon'));
        expect(screen.getByText('Remove from Queue')).toBeTruthy();
        expect(screen.getByText('Blocklist & Remove')).toBeTruthy();
    });

    it('shows an empty queue while the statistics are still loading', () => {
        renderWithProviders(
            <QueueManagementWidget serviceName='Radarr' isLoading queueItems={[]} showLabel
                statistics={{ totalItems: 0, monitoredItems: 0, isLoading: true }} />
        );

        expect(screen.getByAltText('Radarr')).toBeTruthy();
        expect(screen.getByText('No items in queue')).toBeTruthy();
        expect(screen.getAllByText('...')).toHaveLength(2);
    });
});

const dnsStats = { domains_being_blocked: 120000, dns_queries_today: 5432, ads_blocked_today: 1234, ads_percentage_today: 22.7, status: 'enabled', timer: null };

describe('DNS blocker widgets', () => {
    it('asks to be configured', () => {
        renderWithProviders(
            <>
                <PiholeWidget id='pihole-none' />
                <AdGuardWidget id='adguard-none' config={{ host: 'adguard' }} />
            </>
        );

        expect(screen.getByText('Please configure the Pi-hole widget in settings')).toBeTruthy();
        expect(screen.getByText('Please configure the AdGuard Home widget in settings')).toBeTruthy();
    });

    it('spins until the first statistics arrive', () => {
        renderWithProviders(<PiholeWidget id='pihole-loading' config={{ host: 'pi.hole', _hasPassword: true }} />);
        expect(screen.getByRole('progressbar')).toBeTruthy();
    });

    it('shows the Pi-hole statistics and pauses blocking from the menu', async () => {
        setLive('dns.stats', 'pihole-data', { data: dnsStats });
        renderWithProviders(<PiholeWidget id='pihole-data' config={{ host: 'pi.hole', _hasPassword: true, showLabel: true, displayName: 'Home DNS' }} />);

        expect(screen.getByText('Home DNS')).toBeTruthy();
        expect(screen.getByAltText('Pi-hole logo')).toBeTruthy();
        expect(screen.getByText('1,234')).toBeTruthy();
        expect(screen.getByText('22.7%')).toBeTruthy();
        expect(screen.getByText('5,432')).toBeTruthy();
        expect(screen.getByText('120,000')).toBeTruthy();
        expect(screen.getByText('Domains on Adlists')).toBeTruthy();

        fireEvent.click(screen.getByText('Disable'));
        fireEvent.click(screen.getByText('5 minutes'));
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('dns.disable', 'pihole-data', { seconds: 300 }));
    });

    it('says blocking is paused and offers to resume', async () => {
        setLive('dns.stats', 'pihole-paused', { data: { ...dnsStats, status: 'disabled' } });
        renderWithProviders(<PiholeWidget id='pihole-paused' config={{ host: 'pi.hole', _hasApiToken: true }} />);

        expect(screen.getByText('Blocking disabled indefinitely')).toBeTruthy();
        fireEvent.click(screen.getByText('Resume'));
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('dns.enable', 'pihole-paused', undefined));
    });

    it('hides the pause button in edit mode', () => {
        setLive('dns.stats', 'pihole-edit', { data: dnsStats });
        renderWithProviders(<PiholeWidget id='pihole-edit' config={{ host: 'pi.hole', _hasApiToken: true }} />, { context: { editMode: true } });

        expect(screen.getByText('Blocked Today')).toBeTruthy();
        expect(screen.queryByText('Disable')).toBeNull();
    });

    it('shows the Pi-hole error with the authentication method in use', () => {
        setLive('dns.stats', 'pihole-error', { error: 'Pi-hole is unreachable' });
        renderWithProviders(<PiholeWidget id='pihole-error' config={{ host: 'pi.hole', _hasApiToken: true }} />);

        expect(screen.getByText('Pi-hole is unreachable')).toBeTruthy();
        expect(screen.getByText('Using API token authentication')).toBeTruthy();
        fireEvent.click(screen.getByText('Retry'));
        expect(realtime.reconnect).toHaveBeenCalled();
    });

    it('shows the AdGuard Home statistics and pauses protection', async () => {
        setLive('dns.stats', 'adguard-data', { data: { ...dnsStats, ads_percentage_today: '15.5' } });
        renderWithProviders(<AdGuardWidget id='adguard-data' config={{ host: 'adguard', _hasUsername: true, _hasPassword: true, showLabel: true }} />);

        expect(screen.getByText('AdGuard Home')).toBeTruthy();
        expect(screen.getByAltText('AdGuard Home logo')).toBeTruthy();
        expect(screen.getByText('15.5%')).toBeTruthy();
        expect(screen.getByText('Blocked Malware')).toBeTruthy();

        fireEvent.click(screen.getByText('Disable'));
        fireEvent.click(screen.getByText('Indefinitely'));
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('dns.disable', 'adguard-data', { seconds: null }));
    });

    it('shows the AdGuard Home error', () => {
        setLive('dns.stats', 'adguard-error', { error: 'AdGuard Home is unreachable' });
        renderWithProviders(<AdGuardWidget id='adguard-error' config={{ host: 'adguard', username: 'u', password: 'p' }} />);

        expect(screen.getByText('AdGuard Home is unreachable')).toBeTruthy();
        expect(screen.getByText('Using Basic Authentication')).toBeTruthy();
    });
});

describe('media server widget', () => {
    const session = {
        Id: 's1', UserId: 'u1', UserName: 'alice', Client: 'Web', ApplicationVersion: '1', DeviceName: 'Living room TV', DeviceType: 'tv',
        PlayState: { IsPaused: false, PositionTicks: 18000000000, PlayMethod: 'DirectPlay' },
        NowPlayingItem: { Id: 'i1', Name: 'Pilot', Type: 'Episode', RunTimeTicks: 36000000000, SeriesName: 'Severance', IndexNumber: 1, ParentIndexNumber: 2 }
    };

    it('shows an empty session list when not configured', () => {
        renderWithProviders(<MediaServerWidget id='media-none' config={{ clientType: 'plex' }} />);

        expect(screen.getByText('Plex')).toBeTruthy();
        expect(screen.getByText('Watching (0)')).toBeTruthy();
        expect(screen.getByText('No active items')).toBeTruthy();
        expect(screen.getAllByText('...')).toHaveLength(2);
    });

    it('spins while the first sessions are loading', () => {
        renderWithProviders(<MediaServerWidget id='media-loading' config={{ host: 'jf', _hasApiKey: true, showLabel: false }} />);
        expect(screen.getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByText('Jellyfin')).toBeNull();
    });

    it('shows who is watching what and the library sizes', () => {
        setLive('media.sessions', 'media-data', { data: { sessions: [session], libraryStats: { tvShows: 12, movies: 345 } } });
        renderWithProviders(<MediaServerWidget id='media-data' editMode config={{ host: 'jf', _hasApiKey: true, displayName: 'Living room' }} />);

        expect(screen.getByText('Living room')).toBeTruthy();
        expect(screen.getByText('Watching (1)')).toBeTruthy();
        expect(screen.getByText('Severance S2E1')).toBeTruthy();
        expect(screen.getByText('Pilot')).toBeTruthy();
        expect(screen.getByText('alice')).toBeTruthy();
        expect(screen.getByText('Playing')).toBeTruthy();
        expect(screen.getByText('TV Show')).toBeTruthy();
        expect(screen.getByText('50% / 1h 0m')).toBeTruthy();
        expect(screen.getByText('12')).toBeTruthy();
        expect(screen.getByText('345')).toBeTruthy();
        expect(screen.getByTestId('MoreVertIcon')).toBeTruthy();
    });

    it('shows the error from the server', () => {
        setLive('media.sessions', 'media-error', { error: 'Jellyfin is unreachable' });
        renderWithProviders(<MediaServerWidget id='media-error' config={{ host: 'jf', _hasApiKey: true, clientType: 'emby' }} />);

        expect(screen.getByText('Emby')).toBeTruthy();
        expect(screen.getByText('Jellyfin is unreachable')).toBeTruthy();
    });

    it('loads Jellyfin artwork from the media server itself', () => {
        const withArt = { ...session, NowPlayingItem: { ...session.NowPlayingItem, ImageTags: { Primary: 'tag1' } } };
        setLive('media.sessions', 'media-art', { data: { sessions: [withArt], libraryStats: { tvShows: 1, movies: 1 } } });
        renderWithProviders(<MediaServerWidget id='media-art' config={{ host: 'jf.local', port: '8096', _hasApiKey: true }} />);

        expect((screen.getByAltText('Severance S2E1') as HTMLImageElement).src)
            .toBe('http://jf.local:8096/Items/i1/Images/Primary?tag=tag1&maxHeight=80&maxWidth=80&quality=90');
        expect((screen.getByAltText('Jellyfin') as HTMLImageElement).src).toMatch(/\/icons\/jellyfin\.svg$/);
    });

    it('shows the artwork the server sends for Plex and opens the Plex web app', () => {
        const poster = 'data:image/jpeg;base64,cG9zdGVy';
        const plexSession = { ...session, NowPlayingItem: { ...session.NowPlayingItem, ImageUrl: poster } };
        setLive('media.sessions', 'media-plex', { data: { sessions: [plexSession], libraryStats: { tvShows: 3, movies: 4 } } });
        const opened: string[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            opened.push(this.href);
        });
        renderWithProviders(<MediaServerWidget id='media-plex' config={{ host: 'plex.local', port: '32400', ssl: true, _hasApiKey: true, clientType: 'plex' }} />);

        expect((screen.getByAltText('Severance S2E1') as HTMLImageElement).src).toBe(poster);
        expect((screen.getByAltText('Plex') as HTMLImageElement).src).toMatch(/\/icons\/plex-white\.svg$/);

        fireEvent.click(screen.getByText('Plex'));
        click.mockRestore();

        expect(opened).toEqual(['https://plex.local:32400/web']);
    });

    describe('disabling a user for a while', () => {
        const jellyfin = { host: 'jf', _hasApiKey: true };
        const watching = { sessions: [session], libraryStats: { tvShows: 1, movies: 1 } };
        const idle = { sessions: [], libraryStats: { tvShows: 1, movies: 1 } };
        const watchedTopics = () => vi.mocked(realtime.watch).mock.calls.map(([topic]) => topic);

        afterEach(() => {
            // The confirmation lives outside React's tree, so RTL's cleanup does not remove it
            Swal.close();
            document.querySelectorAll('.swal2-container').forEach((node) => node.remove());
        });

        it('keeps the menu and the list of disabled users away from visitors', () => {
            setLive('media.sessions', 'media-guest', { data: watching });
            setLive('media.disabled', 'media-guest', { data: { users: [{ id: 'd1', userName: 'bob', remainingSeconds: 600 }] } });
            renderWithProviders(<MediaServerWidget id='media-guest' config={jellyfin} />);

            expect(screen.getByText('alice')).toBeTruthy();
            expect(screen.queryByTestId('MoreVertIcon')).toBeNull();
            expect(screen.queryByText('Disabled (1)')).toBeNull();
            // The server would refuse: it is not even asked
            expect(watchedTopics()).toEqual(['media.sessions']);
        });

        it('has no menu for Plex, which cannot disable a user on the server', () => {
            setLive('media.sessions', 'media-plex-admin', { data: watching });
            renderWithProviders(
                <MediaServerWidget id='media-plex-admin' config={{ ...jellyfin, clientType: 'plex' }} />,
                { context: adminContext() }
            );

            expect(screen.getByText('alice')).toBeTruthy();
            expect(screen.queryByTestId('MoreVertIcon')).toBeNull();
            expect(watchedTopics()).toEqual(['media.sessions']);
        });

        it('asks first, then disables the user behind the session for the chosen time', async () => {
            setLive('media.sessions', 'media-admin', { data: watching });
            renderWithProviders(
                <MediaServerWidget id='media-admin' config={{ ...jellyfin, displayName: 'Living room' }} />,
                { context: adminContext() }
            );

            fireEvent.click(screen.getByLabelText('Actions for alice'));
            expect(screen.getByText('Disable alice for')).toBeTruthy();
            for (const label of ['1 hour', '6 hours', '12 hours', '1 day', '1 week']) {
                expect(screen.getByText(label)).toBeTruthy();
            }
            fireEvent.click(screen.getByText('6 hours'));

            expect(await screen.findByText('Disable alice for 6 hours?')).toBeTruthy();
            expect(screen.getByText(/alice is signed out of Living room on every device/)).toBeTruthy();
            expect(realtime.call).not.toHaveBeenCalled();

            Swal.clickConfirm();
            await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('media.disableUser', 'media-admin', { sessionId: 's1', seconds: 21600 }));
        });

        it('disables nobody when the question is answered with cancel', async () => {
            setLive('media.sessions', 'media-cancel', { data: watching });
            renderWithProviders(<MediaServerWidget id='media-cancel' config={jellyfin} />, { context: adminContext() });

            fireEvent.click(screen.getByLabelText('Actions for alice'));
            fireEvent.click(screen.getByText('1 week'));
            await screen.findByText('Disable alice for 1 week?');
            Swal.clickDeny();

            await waitFor(() => expect(document.querySelector('.swal2-container')).toBeNull());
            expect(realtime.call).not.toHaveBeenCalled();
        });

        it('says why when the server refuses to disable someone', async () => {
            vi.mocked(realtime.call).mockRejectedValueOnce(new Error('Administrators cannot be disabled'));
            setLive('media.sessions', 'media-refused', { data: watching });
            renderWithProviders(
                <><ToastInitializer /><MediaServerWidget id='media-refused' config={jellyfin} /></>,
                { context: adminContext() }
            );

            fireEvent.click(screen.getByLabelText('Actions for alice'));
            fireEvent.click(screen.getByText('1 hour'));
            await screen.findByText('Disable alice for 1 hour?');
            Swal.clickConfirm();

            expect(await screen.findByText('Administrators cannot be disabled')).toBeTruthy();
        });

        it('lists who is disabled and for how much longer, also while nothing is playing', () => {
            setLive('media.sessions', 'media-off', { data: idle });
            setLive('media.disabled', 'media-off', {
                data: {
                    users: [
                        { id: 'd1', userName: 'bob', remainingSeconds: 5 * 3600 + 12 * 60 },
                        { id: 'd2', userName: 'carol', remainingSeconds: 5 * 86400 + 3 * 3600 + 59 },
                        { id: 'd3', userName: 'dave', remainingSeconds: 42 * 60 },
                        { id: 'd4', userName: 'erin', remainingSeconds: 40 },
                        { id: 'd5', userName: 'frank', remainingSeconds: 0, error: 'Jellyfin is unreachable' }
                    ]
                }
            });
            renderWithProviders(<MediaServerWidget id='media-off' config={jellyfin} />, { context: adminContext() });

            expect(screen.getByText('Watching (0)')).toBeTruthy();
            expect(screen.getByText('Disabled (5)')).toBeTruthy();
            expect(screen.getByText('bob').parentElement?.textContent).toBe('bob5h 12m leftRestore');
            expect(screen.getByText('5d 3h left')).toBeTruthy();
            expect(screen.getByText('42m left')).toBeTruthy();
            expect(screen.getByText('<1m left')).toBeTruthy();
            // The time is up but access could not be given back: the reason is a hover away, Restore still works
            expect(screen.getByText('Restore failed').getAttribute('title')).toBe('Jellyfin is unreachable');
            expect(screen.getAllByText('Restore')).toHaveLength(5);
        });

        it('restores access with one click, at any moment', async () => {
            setLive('media.sessions', 'media-restore', { data: watching });
            setLive('media.disabled', 'media-restore', {
                data: { users: [{ id: 'd1', userName: 'bob', remainingSeconds: 86000 }, { id: 'd2', userName: 'carol', remainingSeconds: 60 }] }
            });
            renderWithProviders(<MediaServerWidget id='media-restore' config={jellyfin} />, { context: adminContext() });

            fireEvent.click(screen.getAllByText('Restore')[1]);

            await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('media.enableUser', 'media-restore', { id: 'd2' }));
            // No question asked: giving access back does no harm
            expect(document.querySelector('.swal2-container')).toBeNull();
        });

        it('says why when access cannot be restored', async () => {
            vi.mocked(realtime.call).mockRejectedValueOnce(new Error('Jellyfin rejected the saved credentials'));
            setLive('media.sessions', 'media-stuck', { data: idle });
            setLive('media.disabled', 'media-stuck', { data: { users: [{ id: 'd1', userName: 'bob', remainingSeconds: 600 }] } });
            renderWithProviders(
                <><ToastInitializer /><MediaServerWidget id='media-stuck' config={jellyfin} /></>,
                { context: adminContext() }
            );

            fireEvent.click(screen.getByText('Restore'));

            expect(await screen.findByText('Jellyfin rejected the saved credentials')).toBeTruthy();
            expect(screen.getByText('Restore')).toBeTruthy();
        });

        it('shows who is disabled in edit mode, without anything to click', () => {
            setLive('media.sessions', 'media-editing', { data: watching });
            setLive('media.disabled', 'media-editing', { data: { users: [{ id: 'd1', userName: 'bob', remainingSeconds: 600 }] } });
            renderWithProviders(<MediaServerWidget id='media-editing' editMode config={jellyfin} />, { context: adminContext() });

            expect(screen.getByText('Disabled (1)')).toBeTruthy();
            expect(screen.getByText('10m left')).toBeTruthy();
            expect(screen.queryByText('Restore')).toBeNull();
            // Only the widget's own edit menu is left
            expect(screen.getAllByTestId('MoreVertIcon')).toHaveLength(1);
            expect(screen.queryByLabelText('Actions for alice')).toBeNull();
        });
    });
});

describe('media request manager widget', () => {
    const request = {
        id: 1, type: 'movie', status: 1, createdAt: '2025-03-04T10:00:00Z', updatedAt: '2025-03-04T10:00:00Z', profileName: 'HD',
        media: { id: 10, mediaType: 'movie' as const, tmdbId: 438631, status: 2, title: 'Dune', releaseDate: '2021-10-22' },
        requestedBy: { id: 1, displayName: 'bob', username: 'bob' }
    };

    it('shows the search box and no requests when not configured', () => {
        renderWithProviders(<MediaRequestManagerWidget id='req-none' service='jellyseerr' showLabel />);

        expect(screen.getByText('Jellyseerr')).toBeTruthy();
        expect(screen.getByPlaceholderText('Search for movies or TV shows...')).toBeTruthy();
        expect(screen.getByText('Requests (0)')).toBeTruthy();
        expect(screen.getByText('No requests found')).toBeTruthy();
    });

    it('spins while the requests are loading and shows a configuration error', () => {
        const { rerender } = renderWithProviders(<MediaRequestManagerWidget id='req-loading' service='overseerr' host='ov' port='5055' _hasApiKey />);
        expect(screen.getByRole('progressbar')).toBeTruthy();

        rerender(<MediaRequestManagerWidget id='req-loading' service='overseerr' host='ov' port='5055' _hasApiKey error='API key rejected' />);
        expect(screen.getByText('Configuration Error')).toBeTruthy();
        expect(screen.getByText('API key rejected')).toBeTruthy();
    });

    it('lists the requests and lets an administrator approve them', () => {
        setLive('media.requests', 'req-data', { data: { requests: [request] } });
        const { unmount } = renderWithProviders(
            <MediaRequestManagerWidget id='req-data' service='jellyseerr' host='js' port='5055' _hasApiKey displayName='Requests' showLabel />
        );

        expect(screen.getByText('Requests (1)')).toBeTruthy();
        expect(screen.getByText('Dune')).toBeTruthy();
        expect(screen.getByText('2021 • Movie')).toBeTruthy();
        expect(screen.getByText('Profile: HD')).toBeTruthy();
        expect(screen.getByText('bob')).toBeTruthy();
        expect(screen.getByText('Pending')).toBeTruthy();
        const guestButtons = screen.queryAllByRole('button').length;
        unmount();

        renderWithProviders(
            <MediaRequestManagerWidget id='req-data' service='jellyseerr' host='js' port='5055' _hasApiKey />,
            { context: adminContext() }
        );
        expect(screen.getByText('Dune')).toBeTruthy();
        expect(screen.getAllByRole('button')).toHaveLength(guestButtons + 2);
    });
});

describe('Docker containers widget', () => {
    const WEB = 'a'.repeat(64);
    const DB = 'b'.repeat(64);
    const OWN = 'c'.repeat(64);
    const snapshot = {
        containers: [
            { id: DB, name: 'db', state: 'exited', status: 'Exited (0) 3 days ago' },
            { id: OWN, name: 'lab-dash', state: 'running', status: 'Up 5 minutes', self: true },
            { id: WEB, name: 'web', state: 'running', status: 'Up 2 hours' }
        ]
    };
    const slow = { timeoutMs: 150_000 };

    afterEach(() => {
        // The confirmation lives outside React's tree, so RTL's cleanup does not remove it
        Swal.close();
        document.querySelectorAll('.swal2-container').forEach((node) => node.remove());
    });

    it('keeps the containers from anyone who is not an administrator', () => {
        setLive('docker.containers', 'docker-guest', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-guest' />);

        expect(screen.getByText('Docker containers are shown to administrators only')).toBeTruthy();
        expect(screen.queryByText('web')).toBeNull();
        expect(screen.queryByText('Retry')).toBeNull();
        // Not even asked for: the server would refuse
        expect(realtime.watch).not.toHaveBeenCalled();
    });

    it('spins until the first list arrives', () => {
        renderWithProviders(<DockerWidget id='docker-loading' />, { context: adminContext() });

        expect(screen.getByText('Docker')).toBeTruthy();
        expect(screen.getByRole('progressbar')).toBeTruthy();
        expect(screen.queryByText('Retry')).toBeNull();
        expect(realtime.watch).toHaveBeenCalledWith('docker.containers', 'docker-loading', expect.any(Function));
    });

    it('lists the containers by name with their state', () => {
        setLive('docker.containers', 'docker-list', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-list' />, { context: adminContext() });

        expect(screen.getByText('db')).toBeTruthy();
        expect(screen.getByText('web')).toBeTruthy();
        expect(screen.getByText('lab-dash')).toBeTruthy();
        expect(screen.getByText('Exited (0) 3 days ago')).toBeTruthy();
        expect(screen.getByText('Up 2 hours')).toBeTruthy();
        expect(screen.getByText('Up 5 minutes · this dashboard')).toBeTruthy();
        expect(screen.getAllByLabelText('running')).toHaveLength(2);
        expect(screen.getAllByLabelText('exited')).toHaveLength(1);
    });

    it('offers to start what is stopped, and to stop or restart what is running', () => {
        setLive('docker.containers', 'docker-buttons', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-buttons' />, { context: adminContext() });

        expect(screen.getByLabelText('Start db')).toBeTruthy();
        expect(screen.queryByLabelText('Stop db')).toBeNull();
        expect(screen.queryByLabelText('Restart db')).toBeNull();
        expect(screen.getByLabelText('Stop web')).toBeTruthy();
        expect(screen.getByLabelText('Restart web')).toBeTruthy();
        expect(screen.queryByLabelText('Start web')).toBeNull();
    });

    it('starts a container at once, and waits as long as Docker may need', async () => {
        setLive('docker.containers', 'docker-start', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-start' />, { context: adminContext() });

        fireEvent.click(screen.getByLabelText('Start db'));

        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('docker.start', 'docker-start', { id: DB }, slow));
        expect(document.querySelector('.swal2-container')).toBeNull();
    });

    it('asks before stopping or restarting a container', async () => {
        setLive('docker.containers', 'docker-stop', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-stop' />, { context: adminContext() });

        fireEvent.click(screen.getByLabelText('Stop web'));
        await screen.findByText('Stop web?');
        expect(realtime.call).not.toHaveBeenCalled();
        Swal.clickConfirm();
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('docker.stop', 'docker-stop', { id: WEB }, slow));

        fireEvent.click(await screen.findByLabelText('Restart web'));
        await screen.findByText('Restart web?');
        Swal.clickConfirm();
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('docker.restart', 'docker-stop', { id: WEB }, slow));
    });

    it('leaves the container alone when the question is answered with Cancel', async () => {
        setLive('docker.containers', 'docker-cancel', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-cancel' />, { context: adminContext() });

        fireEvent.click(screen.getByLabelText('Stop web'));
        await screen.findByText('Stop web?');
        Swal.clickDeny();

        await waitFor(() => expect(document.querySelector('.swal2-container')).toBeNull());
        expect(realtime.call).not.toHaveBeenCalled();
    });

    it('does not offer to stop the dashboard itself, and warns before restarting it', async () => {
        setLive('docker.containers', 'docker-self', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-self' />, { context: adminContext() });

        expect(screen.queryByLabelText('Stop lab-dash')).toBeNull();
        fireEvent.click(screen.getByLabelText('Restart lab-dash'));

        await screen.findByText('Restart lab-dash?');
        expect(screen.getByText('Lab Dash runs in this container. The dashboard will be unavailable until it is back up.')).toBeTruthy();
        Swal.clickConfirm();
        await waitFor(() => expect(realtime.call).toHaveBeenCalledWith('docker.restart', 'docker-self', { id: OWN }, slow));
    });

    it('shows that a container is being worked on until Docker is done', async () => {
        let finish: () => void = () => undefined;
        vi.mocked(realtime.call).mockReturnValueOnce(new Promise<undefined>((resolve) => {
            finish = () => resolve(undefined);
        }));
        setLive('docker.containers', 'docker-busy', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-busy' />, { context: adminContext() });

        fireEvent.click(screen.getByLabelText('Start db'));

        // Only that row: the others can still be used
        await waitFor(() => expect(screen.queryByLabelText('Start db')).toBeNull());
        expect(screen.getAllByRole('progressbar')).toHaveLength(1);
        expect(screen.getByLabelText('Stop web')).toBeTruthy();

        finish();
        expect(await screen.findByLabelText('Start db')).toBeTruthy();
        expect(screen.queryByRole('progressbar')).toBeNull();
    });

    it('says why when Docker could not do it', async () => {
        vi.mocked(realtime.call).mockRejectedValueOnce(new Error('Bind for 0.0.0.0:80 failed: port is already allocated'));
        setLive('docker.containers', 'docker-refused', { data: snapshot });
        renderWithProviders(<><ToastInitializer /><DockerWidget id='docker-refused' /></>, { context: adminContext() });

        fireEvent.click(screen.getByLabelText('Start db'));

        expect(await screen.findByText('Bind for 0.0.0.0:80 failed: port is already allocated')).toBeTruthy();
        expect(await screen.findByLabelText('Start db')).toBeTruthy();
    });

    it('hides the buttons in edit mode', () => {
        setLive('docker.containers', 'docker-edit', { data: snapshot });
        renderWithProviders(<DockerWidget id='docker-edit' />, { context: adminContext({ editMode: true }) });

        expect(screen.getByText('web')).toBeTruthy();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
    });

    it('says how to give it access when Docker is not reachable, with a retry', () => {
        const error = 'Docker is not reachable at /var/run/docker.sock. Mount /var/run/docker.sock into the Lab Dash container or set DOCKER_HOST.';
        setLive('docker.containers', 'docker-error', { error });
        renderWithProviders(<DockerWidget id='docker-error' />, { context: adminContext() });

        expect(screen.getByText(error)).toBeTruthy();
        expect(screen.queryByRole('progressbar')).toBeNull();
        fireEvent.click(screen.getByText('Retry'));
        expect(realtime.reconnect).toHaveBeenCalled();
    });

    it('keeps the last list on screen when an update fails', () => {
        setLive('docker.containers', 'docker-stale', { data: snapshot, error: 'Docker did not answer in time' });
        renderWithProviders(<DockerWidget id='docker-stale' />, { context: adminContext() });

        expect(screen.getByText('Docker did not answer in time')).toBeTruthy();
        expect(screen.getByText('web')).toBeTruthy();
        expect(screen.getByLabelText('Stop web')).toBeTruthy();
        expect(screen.queryByText('Retry')).toBeNull();
    });

    it('says so when there are no containers', () => {
        setLive('docker.containers', 'docker-empty', { data: { containers: [] } });
        renderWithProviders(<DockerWidget id='docker-empty' />, { context: adminContext() });

        expect(screen.getByText('No containers')).toBeTruthy();
    });
});
