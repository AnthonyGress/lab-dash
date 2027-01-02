import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeItem, renderWithProviders } from './render';
import { setLive } from './widgets-helpers';
import { DiskMonitorWidget } from '../../src/components/dashboard/base-items/widgets/DiskMonitorWidget';
import GroupWidget from '../../src/components/dashboard/base-items/widgets/GroupWidget';
import { GroupWidgetItem } from '../../src/components/dashboard/base-items/widgets/GroupWidgetItem';
import { DiskUsageBar } from '../../src/components/dashboard/base-items/widgets/SystemMonitorWidget/DiskUsageWidget';
import { GaugeWidget } from '../../src/components/dashboard/base-items/widgets/SystemMonitorWidget/GaugeWidget';
import { SystemMonitorWidget } from '../../src/components/dashboard/base-items/widgets/SystemMonitorWidget/SystemMonitorWidget';
import { WeatherWidget } from '../../src/components/dashboard/base-items/widgets/WeatherWidget';
import { realtime } from '../../src/realtime/socket';
import { DashboardItem, ITEM_TYPE } from '../../src/types';

const GiB = 1024 ** 3;

const metrics = {
    cpu: { currentLoad: 42.4, main: 50, physicalCores: 8, manufacturer: 'AMD', brand: 'Ryzen' },
    memory: { total: 32, active: 8, totalInstalled: 32 },
    disk: [{ fs: '/dev/sda1', mount: '/', size: 1000e9, used: 500e9, use: 50 }],
    network: { iface: 'eth0', rx_sec: 2 * 1024 * 1024, tx_sec: 512 * 1024, speed: 1000 },
    system: { arch: 'x64', distro: 'Debian', release: '12', kernel: '6.1', uptime: 3600 }
};

describe('system monitor widget', () => {
    it('shows a skeleton until the first reading arrives', () => {
        renderWithProviders(<SystemMonitorWidget id='sys-loading' />);
        expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
        expect(screen.queryByText('CPU')).toBeNull();
        expect(screen.queryByText(/Disk Usage/)).toBeNull();
    });

    it('shows the gauges, disk usage and internet status from the readings', () => {
        setLive('system.metrics', 'sys-data', { data: metrics });
        setLive('internet.status', undefined, { data: { status: 'online' } });
        renderWithProviders(<SystemMonitorWidget id='sys-data' config={{ gauges: ['cpu', 'temp', 'ram', 'network'] }} />);

        expect(screen.getByText('CPU')).toBeTruthy();
        expect(screen.getByText('42%')).toBeTruthy();
        expect(screen.getByText('TEMP')).toBeTruthy();
        expect(screen.getByText('122°F')).toBeTruthy();
        expect(screen.getByText('RAM')).toBeTruthy();
        expect(screen.getByText('25%')).toBeTruthy();
        expect(screen.getByText('NET')).toBeTruthy();
        expect(screen.getByText('512 KB')).toBeTruthy();
        expect(screen.getByText('2 MB')).toBeTruthy();
        expect(screen.getByText('Disk Usage: 50.0%')).toBeTruthy();
        expect(screen.getByText('500 GB / 1 TB')).toBeTruthy();

        // The info button opens the system information dialog
        fireEvent.click(screen.getAllByRole('button')[0]);
        expect(screen.getByText('System Information')).toBeTruthy();
        expect(screen.getByText(/8 Core AMD Ryzen/)).toBeTruthy();
        expect(screen.getByText(/Connected/)).toBeTruthy();
    });

    it('shows the AMD graphics card in the gauges and the system information', () => {
        const gpu = { vendor: 'AMD', usage: 37.4, temperature: 61.5, memoryTemperature: 58, fanSpeed: 1340, vramUsed: 2 * GiB, vramTotal: 16 * GiB };
        setLive('system.metrics', 'sys-gpu', { data: { ...metrics, gpu } });
        renderWithProviders(<SystemMonitorWidget id='sys-gpu' config={{ temperatureUnit: 'celsius', gauges: ['gpu', 'gputemp', 'none'] }} />);

        expect(screen.getAllByText('GPU')).toHaveLength(2);
        expect(screen.getByText('37%')).toBeTruthy();
        expect(screen.getByText('62°C')).toBeTruthy();

        fireEvent.click(screen.getAllByRole('button')[0]);
        const line = (label: string) => screen.getByText(label).parentElement?.textContent;
        expect(line('GPU:')).toBe('GPU: AMD');
        expect(line('GPU Usage:')).toBe('GPU Usage: 37%');
        expect(line('GPU Temperature:')).toBe('GPU Temperature: 62°C');
        expect(line('VRAM Temperature:')).toBe('VRAM Temperature: 58°C');
        expect(line('VRAM Usage:')).toBe('VRAM Usage: 2 GB / 16 GB');
        expect(line('GPU Fan:')).toBe('GPU Fan: 1340 RPM');
    });

    it('shows empty GPU gauges and no GPU details on a host without an AMD graphics card', () => {
        setLive('system.metrics', 'sys-no-gpu', { data: { ...metrics, gpu: null } });
        renderWithProviders(<SystemMonitorWidget id='sys-no-gpu' config={{ gauges: ['gpu', 'gputemp', 'none'] }} />);

        expect(screen.getByText('0%')).toBeTruthy();
        expect(screen.getByText('0°F')).toBeTruthy();

        fireEvent.click(screen.getAllByRole('button')[0]);
        expect(screen.getByText('System Information')).toBeTruthy();
        expect(screen.queryByText('GPU:')).toBeNull();
        expect(screen.queryByText('GPU Fan:')).toBeNull();
    });

    it('respects celsius and the hidden sections', () => {
        setLive('system.metrics', 'sys-celsius', { data: metrics });
        renderWithProviders(
            <SystemMonitorWidget id='sys-celsius' editMode
                config={{ temperatureUnit: 'celsius', gauges: ['temp', 'none'], showDiskUsage: false, showSystemInfo: false }} />
        );

        expect(screen.getByText('50°C')).toBeTruthy();
        expect(screen.queryByText('CPU')).toBeNull();
        expect(screen.queryByText(/Disk Usage/)).toBeNull();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
    });

    it('shows the error from the server with a retry button', () => {
        setLive('system.metrics', 'sys-error', { error: 'System metrics unavailable' });
        renderWithProviders(<SystemMonitorWidget id='sys-error' />);

        expect(screen.getByText('System metrics unavailable')).toBeTruthy();
        fireEvent.click(screen.getByText('Retry'));
        expect(realtime.reconnect).toHaveBeenCalled();
    });

    it('renders a gauge with its value, suffix and title', () => {
        const { rerender } = renderWithProviders(<GaugeWidget title='CPU' value={37} />);
        expect(screen.getByText('37%')).toBeTruthy();
        expect(screen.getByText('CPU')).toBeTruthy();

        rerender(<GaugeWidget title='TEMP' value={70} temperature isFahrenheit />);
        expect(screen.getByText('70°F')).toBeTruthy();

        rerender(<GaugeWidget title='NET' value={1} total={1000} customContent={<span>custom</span>} />);
        expect(screen.getByText('custom')).toBeTruthy();
        expect(screen.queryByText('1%')).toBeNull();
    });

    it('renders the disk usage bar in gigabytes and terabytes', () => {
        renderWithProviders(<DiskUsageBar totalSpace={2000} usedSpace={750} usedPercentage={37.5} />);
        expect(screen.getByText('Disk Usage: 37.5%')).toBeTruthy();
        expect(screen.getByText('750 GB / 2 TB')).toBeTruthy();
    });
});

describe('disk monitor widget', () => {
    const disks = [
        { fs: '/dev/sda1', type: 'ext4', size: 1000 * GiB, used: 500 * GiB, available: 500 * GiB, use: 50, mount: '/' },
        { fs: '/dev/sdb1', type: 'ext4', size: 4000 * GiB, used: 1000 * GiB, available: 3000 * GiB, use: 25, mount: '/mnt/media' },
        { fs: '//nas/share', type: 'cifs', size: 10 * GiB, used: 1 * GiB, available: 9 * GiB, use: 10, mount: '/mnt/nas' }
    ];
    const selected = [
        { mount: '/', customName: 'Root', showMountPath: true },
        { mount: '/mnt/media', customName: 'Media' },
        { mount: '/mnt/nas', customName: 'NAS' }
    ];

    it('shows a skeleton per selected disk, then that no disks are configured', () => {
        const { rerender } = renderWithProviders(<DiskMonitorWidget id='disk-loading' config={{ selectedDisks: selected }} />);
        expect(screen.getByText('Disk Monitor')).toBeTruthy();
        expect(screen.getByRole('status', { name: 'Loading' }).children).toHaveLength(selected.length);
        expect(screen.queryByText('No disks configured')).toBeNull();

        setLive('system.disks', 'disk-loading', { data: disks });
        rerender(<DiskMonitorWidget id='disk-loading' config={{ selectedDisks: [], showName: false }} />);
        expect(screen.queryByText('Disk Monitor')).toBeNull();
        expect(screen.queryByRole('status', { name: 'Loading' })).toBeNull();
        expect(screen.getByText('No disks configured')).toBeTruthy();
    });

    it('shows the selected disks with their usage, skipping network shares', () => {
        setLive('system.disks', 'disk-data', { data: disks });
        renderWithProviders(<DiskMonitorWidget id='disk-data' config={{ selectedDisks: selected, layout: '1x5' }} />);

        expect(screen.getByText('Root')).toBeTruthy();
        expect(screen.getByText('/')).toBeTruthy();
        expect(screen.getByText('50.0%')).toBeTruthy();
        expect(screen.getByText('Free: 500.0 GB')).toBeTruthy();
        expect(screen.getByText('Total: 1.0 TB')).toBeTruthy();
        expect(screen.getByText('Media')).toBeTruthy();
        expect(screen.queryByText('/mnt/media')).toBeNull();
        expect(screen.getByText('25.0%')).toBeTruthy();
        expect(screen.getByText('Total: 4.0 TB')).toBeTruthy();
        expect(screen.queryByText('NAS')).toBeNull();
    });

    it('shows the error from the server', () => {
        setLive('system.disks', 'disk-error', { error: 'boom' });
        renderWithProviders(<DiskMonitorWidget id='disk-error' config={{ selectedDisks: selected }} />);

        expect(screen.getByText('Configuration Error')).toBeTruthy();
        expect(screen.getByText('Failed to fetch disk information')).toBeTruthy();
    });
});

describe('group widgets', () => {
    const items = [
        { id: 'g1', name: 'Plex', url: 'http://plex.local', icon: 'plex.svg' },
        { id: 'g2', name: 'Sonarr', url: 'http://sonarr.local', icon: 'sonarr.svg', showLabel: false },
        { id: 'g3', name: 'Radarr', url: 'http://radarr.local', icon: 'radarr.svg' },
        { id: 'g4', name: 'Hidden', url: 'http://hidden.local', icon: 'hidden.svg' }
    ];

    it('renders the group name and up to the allowed number of shortcuts', () => {
        renderWithProviders(<GroupWidget id='group-1' name='Media' items={items} />);

        expect(screen.getByText('Media')).toBeTruthy();
        expect(screen.getByAltText('Plex')).toBeTruthy();
        expect(screen.getByText('Plex')).toBeTruthy();
        expect(screen.getByAltText('Sonarr')).toBeTruthy();
        expect(screen.queryByText('Sonarr')).toBeNull();
        expect(screen.getByAltText('Radarr')).toBeTruthy();
        expect(screen.queryByAltText('Hidden')).toBeNull();
        expect(screen.getAllByRole('link')).toHaveLength(3);
        expect(screen.queryByTitle('Edit group to add items')).toBeNull();
        expect(screen.queryByTestId('MoreVertIcon')).toBeNull();
    });

    it('offers an add slot and edit menus in edit mode, and calls back on edit and delete', () => {
        const onEdit = vi.fn();
        const onRemove = vi.fn();
        const onItemEdit = vi.fn();
        renderWithProviders(
            <GroupWidget id='group-2' name='Servers' items={items.slice(0, 1)} maxItems='6_2x3' isEditing showLabel={false}
                onEdit={onEdit} onRemove={onRemove} onItemEdit={onItemEdit} />
        );

        expect(screen.queryByText('Servers')).toBeNull();
        expect(screen.getByTitle('Edit group to add items')).toBeTruthy();
        expect(screen.queryAllByRole('link')).toHaveLength(0);

        // The first menu belongs to the group, the second to its only shortcut
        const menus = screen.getAllByTestId('MoreVertIcon');
        expect(menus).toHaveLength(2);
        fireEvent.click(menus[0]);
        fireEvent.click(screen.getByText('Edit'));
        expect(onEdit).toHaveBeenCalledTimes(1);
        fireEvent.click(menus[0]);
        fireEvent.click(screen.getByText('Delete'));
        expect(onRemove).toHaveBeenCalledTimes(1);

        // The group's menu is still fading out, so its entries are in the DOM next to the shortcut's
        fireEvent.click(menus[1]);
        const edits = screen.getAllByText('Edit');
        fireEvent.click(edits[edits.length - 1]);
        expect(onItemEdit).toHaveBeenCalledWith('g1');
    });

    it('renders the dashboard group item around its group', () => {
        const group = makeItem(ITEM_TYPE.GROUP_WIDGET, { id: 'group-3', label: 'Downloads', config: { items: items.slice(0, 2), maxItems: 3 } });
        renderWithProviders(
            <GroupWidgetItem id={group.id} label={group.label} config={group.config} editMode={false} />,
            { context: { dashboardLayout: [group] } }
        );

        expect(document.querySelector('[data-widget-id="group-3"]')).not.toBeNull();
        expect(screen.getByText('Downloads')).toBeTruthy();
        expect(screen.getByAltText('Plex')).toBeTruthy();
        expect(screen.getByAltText('Sonarr')).toBeTruthy();
    });

    it('hides the group label when the item says so', () => {
        renderWithProviders(<GroupWidgetItem id='group-4' label='Quiet' config={{ items: items.slice(0, 1), showLabel: false }} editMode />);

        expect(screen.queryByText('Quiet')).toBeNull();
        expect(screen.getByAltText('Plex')).toBeTruthy();
        expect(screen.getByTitle('Edit group to add items')).toBeTruthy();
    });
});

describe('a group as a grid of its own', () => {
    const shortcut = (id: string, cell?: { x: number; y: number }) =>
        ({ id, name: id.toUpperCase(), url: `http://${id}.local`, icon: `${id}.svg`, ...(cell ? { cell } : {}) });
    const four = ['a', 'b', 'c', 'd'].map(id => shortcut(id));

    const percent = (value: string) => parseFloat(value);
    /** The cell an element is drawn in, and the shape of the grid, read back from its box */
    const placeOf = (node: Element | null) => {
        const { left, top, width, height } = (node as HTMLElement).style;

        return {
            x: Math.round(percent(left) / percent(width)),
            y: Math.round(percent(top) / percent(height)),
            columns: Math.round(100 / percent(width)),
            rows: Math.round(100 / percent(height))
        };
    };
    const cellOf = (node: Element | null) => {
        const { x, y } = placeOf(node);
        return { x, y };
    };
    const shortcutNode = (id: string) => document.querySelector(`[data-type="group-item"][data-item-id="${id}"]`) as HTMLElement;
    /** The shortcut itself inside its cell: the part that is grabbed to drag it */
    const tileOf = (id: string) => shortcutNode(id).querySelector('[data-type="group-item-tile"]') as HTMLElement;
    const cells = (ids: string[]) => Object.fromEntries(ids.map(id => [id, cellOf(shortcutNode(id))]));
    const landingCell = () => document.querySelector('[data-type="group-drop-cell"]');
    const addSlot = () => document.querySelector('[data-type="group-add-slot"]');

    // jsdom lays nothing out, so the group, its grid and its cells are given boxes on screen:
    // a grid 400 wide and 200 tall, below a 40 tall title
    const GRID = { left: 0, top: 40, width: 400, height: 200 };
    const boxOf = (left: number, top: number, width: number, height: number) =>
        ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    let layOutSpy: { mockRestore: () => void } | undefined;
    const layOut = () => layOutSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const { type } = this.dataset;

        if (type === 'group-container') return boxOf(0, 0, 400, 240);
        if (type === 'group-items') return boxOf(GRID.left, GRID.top, GRID.width, GRID.height);
        if (type === 'group-item') {
            const { left, top, width, height } = this.style;
            return boxOf(
                GRID.left + (percent(left) / 100) * GRID.width,
                GRID.top + (percent(top) / 100) * GRID.height,
                (percent(width) / 100) * GRID.width,
                (percent(height) / 100) * GRID.height
            );
        }
        return boxOf(0, 0, 0, 0);
    });
    const settle = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
    // jsdom counts as a touch device, where a shortcut has to be held this long before it can be dragged
    const HOLD = 150;

    /** Presses on an element at the middle of a shortcut's cell and carries the pointer a distance across the screen, without letting go */
    const pressAndCarry = async (target: HTMLElement, node: HTMLElement, x: number, y: number) => {
        const box = node.getBoundingClientRect();
        const from = { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };

        fireEvent.pointerDown(target, { ...from, button: 0, isPrimary: true, pointerId: 1 });
        await settle(HOLD);
        fireEvent.pointerMove(document, { clientX: from.clientX + x, clientY: from.clientY + y, isPrimary: true, pointerId: 1 });
        await settle();
    };
    /** Picks a shortcut up by its middle and carries it a distance across the screen, without letting go */
    const dragBy = (node: HTMLElement, x: number, y: number) =>
        pressAndCarry(node.querySelector('[data-type="group-item-tile"]') as HTMLElement, node, x, y);
    // For a moment after a drag ends, clicks are swallowed so that letting go does not also click the shortcut
    const RELEASE = 60;
    const drop = async () => {
        fireEvent.pointerUp(document, { isPrimary: true, pointerId: 1 });
        await settle(RELEASE);
    };

    afterEach(() => {
        layOutSpy?.mockRestore();
        layOutSpy = undefined;
    });

    it('has the columns and rows of its layout', () => {
        const gridOf = (maxItems?: string | number) => {
            const { unmount } = renderWithProviders(<GroupWidget id='shape' name='Shape' items={four.slice(0, 1)} maxItems={maxItems} />);
            const { columns, rows } = placeOf(shortcutNode('a'));
            unmount();
            return `${columns}x${rows}`;
        };

        expect(gridOf('3')).toBe('3x1');
        expect(gridOf('6_3x2')).toBe('3x2');
        expect(gridOf('6_2x3')).toBe('2x3');
        expect(gridOf('8_4x2')).toBe('4x2');
        // Saved before layouts existed
        expect(gridOf(6)).toBe('3x2');
        expect(gridOf()).toBe('3x1');
    });

    it('never has more rows than its layout, however many shortcuts or however little room', () => {
        renderWithProviders(<GroupWidget id='rows' name='Rows' items={[...four, shortcut('e'), shortcut('f'), shortcut('g'), shortcut('h')]} maxItems='8_4x2' />);

        // Two rows of four: the cells are shares of the grid, so they shrink with it and nothing scrolls out of sight
        expect(cells(['a', 'd', 'e', 'h'])).toEqual({ a: { x: 0, y: 0 }, d: { x: 3, y: 0 }, e: { x: 0, y: 1 }, h: { x: 3, y: 1 } });
    });

    it('shares spare height out as equal gaps above, between and below its rows', () => {
        const styleOf = (selector: string) => getComputedStyle(document.querySelector(selector) as HTMLElement);
        /** The most height the grid takes in a room of a given height, from its layout */
        const gridHeightOf = (maxItems: string, room: number) => {
            const { unmount } = renderWithProviders(<GroupWidget id='gaps' name='Gaps' items={four.slice(0, 1)} maxItems={maxItems} isEditing dropCell={{ x: 1, y: 0 }} />);
            const { maxHeight } = styleOf('[data-type="group-items"]');

            // A shortcut, the cell a new one would go in and the cell a dragged one would land in are all capped
            // at full height and centred in their cells, which hold half a gap on either side of them
            for (const selector of ['[data-type="group-item"]', '[data-type="group-add-slot"]', '[data-type="group-drop-cell"]']) {
                expect(styleOf(selector).alignItems).toBe('center');
                expect(styleOf(`${selector} > *`).maxHeight).toBe('84px');
            }
            unmount();

            // jsdom lays nothing out, but does reduce the rule to a share of the room plus one shortcut
            const share = /^calc\(([\d.]+) \* \(100% \+ 84px\)\)$/.exec(maxHeight);
            expect(share).not.toBeNull();
            return Number(share![1]) * (room + 84);
        };

        // The gap that splits the spare height equally: the grid is centred and one gap short of the room,
        // half a gap at either end, and each of its rows is a full-height shortcut and a gap
        const ROOM = 300;
        for (const [maxItems, rows] of [['3', 1], ['8_4x2', 2], ['6_2x3', 3]] as const) {
            const gap = (ROOM - rows * 84) / (rows + 1);
            const gridHeight = gridHeightOf(maxItems, ROOM);

            expect(gridHeight).toBeCloseTo(ROOM - gap, 2);
            expect(gridHeight / rows).toBeCloseTo(84 + gap, 2);
        }

        // In a room too small for full-height shortcuts the rule asks for more than the room, so the grid just fills it
        expect(gridHeightOf('8_4x2', 120)).toBeGreaterThan(120);
    });

    it('lays shortcuts saved without cells out in list order', () => {
        renderWithProviders(<GroupWidget id='legacy' name='Legacy' items={four} maxItems='6_3x2' />);

        expect(cells(['a', 'b', 'c', 'd'])).toEqual({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, c: { x: 2, y: 0 }, d: { x: 0, y: 1 } });
        expect(addSlot()).toBeNull();
        expect(landingCell()).toBeNull();
    });

    it('draws each shortcut in the cell it was put in and offers the first free cell for a new one', () => {
        const placed = [shortcut('a', { x: 3, y: 1 }), shortcut('b', { x: 0, y: 0 }), shortcut('c', { x: 2, y: 0 })];
        renderWithProviders(<GroupWidget id='placed' name='Placed' items={placed} maxItems='8_4x2' isEditing />);

        expect(cells(['a', 'b', 'c'])).toEqual({ a: { x: 3, y: 1 }, b: { x: 0, y: 0 }, c: { x: 2, y: 0 } });
        expect(cellOf(addSlot())).toEqual({ x: 1, y: 0 });
    });

    it('offers no cell for a new shortcut when it is full', () => {
        renderWithProviders(<GroupWidget id='full' name='Full' items={four.slice(0, 3)} maxItems='3' isEditing />);

        expect(addSlot()).toBeNull();
    });

    it('cannot be rearranged outside edit mode', async () => {
        layOut();
        const onItemsChange = vi.fn();
        renderWithProviders(<GroupWidget id='locked' name='Locked' items={four} maxItems='8_4x2' onItemsChange={onItemsChange} />);

        expect(tileOf('a').getAttribute('aria-roledescription')).toBeNull();
        await dragBy(shortcutNode('a'), 200, 0);
        expect(landingCell()).toBeNull();
        await drop();
        expect(onItemsChange).not.toHaveBeenCalled();
    });

    it('moves a dragged shortcut to the cell under it, shifting the ones in its way right', async () => {
        layOut();
        const onItemsChange = vi.fn();
        const onItemDragOut = vi.fn();
        renderWithProviders(
            <GroupWidget id='move' name='Move' items={four} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} onItemDragOut={onItemDragOut} />
        );

        expect(tileOf('a').getAttribute('aria-roledescription')).toBe('draggable');

        // Two cells to the right, onto C: C and D give way, D wrapping to the next row
        await dragBy(shortcutNode('a'), 200, 0);

        expect(cellOf(landingCell())).toEqual({ x: 2, y: 0 });
        expect(cells(['b', 'c', 'd'])).toEqual({ b: { x: 1, y: 0 }, c: { x: 3, y: 0 }, d: { x: 0, y: 1 } });
        // The dragged shortcut stays in its cell and follows the pointer
        expect(cellOf(shortcutNode('a'))).toEqual({ x: 0, y: 0 });
        expect(shortcutNode('a').style.transform).toBe('translate3d(200px, 0px, 0)');
        expect(onItemsChange).not.toHaveBeenCalled();

        await drop();

        expect(onItemsChange).toHaveBeenCalledTimes(1);
        expect(onItemsChange.mock.calls[0][0].map((item: { id: string; cell: unknown }) => [item.id, item.cell])).toEqual([
            ['a', { x: 2, y: 0 }],
            ['b', { x: 1, y: 0 }],
            ['c', { x: 3, y: 0 }],
            ['d', { x: 0, y: 1 }]
        ]);
        expect(onItemDragOut).not.toHaveBeenCalled();
        expect(landingCell()).toBeNull();
    });

    it('is not dragged by the space around a shortcut in its cell', async () => {
        layOut();
        const onItemsChange = vi.fn();
        renderWithProviders(<GroupWidget id='space' name='Space' items={four} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} />);

        // Pressing the cell rather than the shortcut in it: left for the dashboard, which drags the group
        await pressAndCarry(shortcutNode('a'), shortcutNode('a'), 200, 0);
        expect(landingCell()).toBeNull();
        expect(shortcutNode('a').style.transform).toBe('');
        await drop();
        expect(onItemsChange).not.toHaveBeenCalled();
    });

    it('puts the others back when the shortcut is carried on to a free cell', async () => {
        layOut();
        const onItemsChange = vi.fn();
        renderWithProviders(<GroupWidget id='free' name='Free' items={four} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} />);

        await dragBy(shortcutNode('a'), 200, 0);
        expect(cellOf(shortcutNode('c'))).toEqual({ x: 3, y: 0 });

        // On to the empty cell below C
        fireEvent.pointerMove(document, { clientX: 250, clientY: 190, isPrimary: true, pointerId: 1 });
        await settle();

        expect(cellOf(landingCell())).toEqual({ x: 2, y: 1 });
        expect(cells(['b', 'c', 'd'])).toEqual({ b: { x: 1, y: 0 }, c: { x: 2, y: 0 }, d: { x: 3, y: 0 } });

        await drop();
        expect(onItemsChange.mock.calls[0][0].map((item: { cell: unknown }) => item.cell)).toEqual([
            { x: 2, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }
        ]);
    });

    it('saves nothing when a shortcut is dropped back where it was', async () => {
        layOut();
        const onItemsChange = vi.fn();
        const placed = four.map((item, index) => ({ ...item, cell: { x: index, y: 0 } }));
        renderWithProviders(<GroupWidget id='same' name='Same' items={placed} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} />);

        await dragBy(shortcutNode('b'), 20, 10);
        expect(cellOf(landingCell())).toEqual({ x: 1, y: 0 });
        await drop();

        expect(onItemsChange).not.toHaveBeenCalled();
    });

    it('hands a shortcut dragged clear of the group to the dashboard instead of moving it', async () => {
        layOut();
        const onItemsChange = vi.fn();
        const onItemDragOut = vi.fn();
        const previews: boolean[] = [];
        const listen = (event: Event) => previews.push((event as CustomEvent).detail.dragging);
        document.addEventListener('dndkit:group-item-preview', listen);
        renderWithProviders(
            <GroupWidget id='out' name='Out' items={four} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} onItemDragOut={onItemDragOut} />
        );

        // Onto C first, then far below the group
        await dragBy(shortcutNode('a'), 200, 0);
        expect(cellOf(shortcutNode('c'))).toEqual({ x: 3, y: 0 });
        fireEvent.pointerMove(document, { clientX: 50, clientY: 600, isPrimary: true, pointerId: 1 });
        await settle();

        // The shortcuts that made room are back and the dashboard is told to show where it will land
        expect(landingCell()).toBeNull();
        expect(cells(['b', 'c', 'd'])).toEqual({ b: { x: 1, y: 0 }, c: { x: 2, y: 0 }, d: { x: 3, y: 0 } });
        expect(previews).toEqual([true]);

        await drop();
        document.removeEventListener('dndkit:group-item-preview', listen);

        expect(onItemDragOut).toHaveBeenCalledWith('a');
        expect(onItemsChange).not.toHaveBeenCalled();
        expect(previews[previews.length - 1]).toBe(false);
    });

    it('moves nothing when the drag is cancelled', async () => {
        layOut();
        const onItemsChange = vi.fn();
        renderWithProviders(<GroupWidget id='cancel' name='Cancel' items={four} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} />);

        await dragBy(shortcutNode('a'), 200, 0);
        expect(landingCell()).not.toBeNull();
        fireEvent.keyDown(document, { code: 'Escape' });
        await settle(RELEASE);

        expect(landingCell()).toBeNull();
        expect(cells(['a', 'c'])).toEqual({ a: { x: 0, y: 0 }, c: { x: 2, y: 0 } });
        expect(onItemsChange).not.toHaveBeenCalled();
    });

    it('gives a copy of a shortcut the first free cell', () => {
        const onItemsChange = vi.fn();
        const placed = [shortcut('a', { x: 0, y: 0 }), shortcut('b', { x: 2, y: 0 })];
        renderWithProviders(<GroupWidget id='copy' name='Copy' items={placed} maxItems='8_4x2' isEditing onItemsChange={onItemsChange} />);

        // The first menu belongs to the group, the others to its shortcuts
        fireEvent.click(screen.getAllByTestId('MoreVertIcon')[2]);
        const duplicates = screen.getAllByText('Duplicate');
        fireEvent.click(duplicates[duplicates.length - 1]);

        const saved = onItemsChange.mock.calls[0][0];
        expect(saved).toHaveLength(3);
        expect(saved.slice(0, 2)).toEqual(placed);
        expect(saved[2]).toMatchObject({ name: 'B', url: 'http://b.local', cell: { x: 1, y: 0 } });
        expect(saved[2].id).not.toBe('b');
    });

    it('hands a copy to the dashboard when it has no free cell', () => {
        const onItemsChange = vi.fn();
        const onItemDuplicate = vi.fn();
        renderWithProviders(
            <GroupWidget id='copy-full' name='Copy' items={four.slice(0, 3)} maxItems='3' isEditing onItemsChange={onItemsChange} onItemDuplicate={onItemDuplicate} />
        );

        fireEvent.click(screen.getAllByTestId('MoreVertIcon')[1]);
        const duplicates = screen.getAllByText('Duplicate');
        fireEvent.click(duplicates[duplicates.length - 1]);

        expect(onItemDuplicate).toHaveBeenCalledWith(expect.objectContaining({ name: 'A' }));
        expect(onItemsChange).not.toHaveBeenCalled();
    });

    it('makes room where a shortcut from the dashboard would land', () => {
        const { rerender } = renderWithProviders(<GroupWidget id='hover' name='Hover' items={four} maxItems='8_4x2' dropCell={{ x: 1, y: 0 }} />);

        expect(cellOf(landingCell())).toEqual({ x: 1, y: 0 });
        expect(cells(['a', 'b', 'c', 'd'])).toEqual({ a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, c: { x: 3, y: 0 }, d: { x: 0, y: 1 } });

        rerender(<GroupWidget id='hover' name='Hover' items={four} maxItems='8_4x2' dropCell={null} />);

        expect(landingCell()).toBeNull();
        expect(cells(['b', 'c', 'd'])).toEqual({ b: { x: 1, y: 0 }, c: { x: 2, y: 0 }, d: { x: 3, y: 0 } });
    });

    it('makes no room when it is full', () => {
        renderWithProviders(<GroupWidget id='hover-full' name='Hover' items={four.slice(0, 3)} maxItems='3' dropCell={{ x: 1, y: 0 }} />);

        expect(landingCell()).toBeNull();
        expect(cells(['a', 'b', 'c'])).toEqual({ a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, c: { x: 2, y: 0 } });
    });

    describe('on the dashboard', () => {
        const plex = makeItem(ITEM_TYPE.APP_SHORTCUT, { id: 'plex', label: 'Plex', url: 'http://plex.local', icon: { path: 'plex.svg', name: 'Plex' }, showLabel: true });
        const makeGroup = (groupItems: object[], maxItems: string = '8_4x2') =>
            makeItem(ITEM_TYPE.GROUP_WIDGET, { id: 'tools', label: 'Tools', config: { items: groupItems, maxItems } as DashboardItem['config'] });
        const renderGroup = (group: DashboardItem, editMode = true) => renderWithProviders(
            <GroupWidgetItem id={group.id} label={group.label} config={group.config} editMode={editMode} />,
            { context: { dashboardLayout: [group, plex] } }
        );
        /** What the dashboard announces for a shortcut whose middle is at a point on screen */
        const dragged = (x: number, y: number) => ({
            id: 'plex',
            data: { current: { type: ITEM_TYPE.APP_SHORTCUT } },
            rect: { current: { translated: boxOf(x - 40, y - 40, 80, 80) } }
        });
        const overGroup = { id: 'group-widget-droppable-tools', data: { current: { groupId: 'tools' } } };
        const announce = (name: string, detail: object) => act(() => {
            document.dispatchEvent(new CustomEvent(`dndkit:${name}`, { detail }));
        });
        const savedGroupItems = (context: { saveLayout: unknown }) => {
            const layout = (context.saveLayout as ReturnType<typeof vi.fn>).mock.calls[0][0] as DashboardItem[];
            return { layout, saved: layout.find(item => item.id === 'tools')?.config?.items as { id: string; name: string; cell: unknown }[] };
        };

        it('shows where a shortcut dragged over it would land, until the drag moves on', () => {
            layOut();
            renderGroup(makeGroup(four));

            // The middle of the second cell of the first row
            announce('group-hover', { groupId: 'tools', rect: dragged(150, 90).rect.current.translated });
            expect(cellOf(landingCell())).toEqual({ x: 1, y: 0 });
            expect(cellOf(shortcutNode('b'))).toEqual({ x: 2, y: 0 });

            announce('group-hover', { groupId: 'tools', rect: dragged(350, 190).rect.current.translated });
            expect(cellOf(landingCell())).toEqual({ x: 3, y: 1 });
            expect(cellOf(shortcutNode('b'))).toEqual({ x: 1, y: 0 });

            // Another group's business
            announce('group-hover', { groupId: 'other', rect: dragged(50, 90).rect.current.translated });
            expect(cellOf(landingCell())).toEqual({ x: 3, y: 1 });

            announce('dragover', { over: null, active: dragged(900, 900) });
            expect(landingCell()).toBeNull();

            announce('group-hover', { groupId: 'tools', rect: dragged(150, 90).rect.current.translated });
            expect(landingCell()).not.toBeNull();
            announce('inactive', {});
            expect(landingCell()).toBeNull();
        });

        it('takes a shortcut dropped on it into the cell it was dropped on', () => {
            layOut();
            const { context } = renderGroup(makeGroup(four));

            announce('app-to-group', { active: dragged(150, 90), over: overGroup, confirmed: true });

            const { layout, saved } = savedGroupItems(context);
            // The shortcut left the dashboard for the group, and B, C and D made room
            expect(layout.map(item => item.id)).toEqual(['tools']);
            expect(saved.map(item => [item.name, item.cell])).toEqual([
                ['A', { x: 0, y: 0 }],
                ['B', { x: 2, y: 0 }],
                ['C', { x: 3, y: 0 }],
                ['D', { x: 0, y: 1 }],
                ['Plex', { x: 1, y: 0 }]
            ]);
            expect(context.setDashboardLayout).toHaveBeenCalledWith(layout);
            expect(landingCell()).toBeNull();
        });

        it('takes a dropped shortcut into its first free cell when it cannot tell where it was dropped', () => {
            // Nothing has a box here, as before the group is first drawn
            const { context } = renderGroup(makeGroup([shortcut('a', { x: 1, y: 0 })]));

            announce('app-to-group', { active: dragged(150, 90), over: overGroup, confirmed: true });

            expect(savedGroupItems(context).saved.map(item => [item.name, item.cell])).toEqual([
                ['A', { x: 1, y: 0 }],
                ['Plex', { x: 0, y: 0 }]
            ]);
        });

        it('takes nothing when it is full, or when the drop was on another group', () => {
            layOut();
            const { context, unmount } = renderGroup(makeGroup(four.slice(0, 3), '3'));

            announce('app-to-group', { active: dragged(150, 90), over: overGroup, confirmed: true });
            expect(context.saveLayout).not.toHaveBeenCalled();
            unmount();

            const { context: other } = renderGroup(makeGroup(four));
            announce('app-to-group', {
                active: dragged(150, 90),
                over: { id: 'group-widget-droppable-other', data: { current: { groupId: 'other' } } },
                confirmed: true
            });
            expect(other.saveLayout).not.toHaveBeenCalled();
        });

        it('keeps a shortcut in its cell when the shortcut is edited', async () => {
            const { context } = renderGroup(makeGroup([shortcut('a', { x: 3, y: 1 }), shortcut('b', { x: 0, y: 0 })]));

            // The first menu belongs to the group, the second to shortcut A
            fireEvent.click(screen.getAllByTestId('MoreVertIcon')[1]);
            const edits = screen.getAllByText('Edit');
            fireEvent.click(edits[edits.length - 1]);

            const name = await screen.findByLabelText(/^Shortcut Name/) as HTMLInputElement;
            await waitFor(() => expect(name.value).toBe('A'));
            fireEvent.change(name, { target: { value: 'Alpha' } });
            fireEvent.click(screen.getByRole('button', { name: 'Update' }));

            await waitFor(() => expect(context.saveLayout).toHaveBeenCalled());
            expect(savedGroupItems(context).saved.map(item => [item.name, item.cell])).toEqual([
                ['Alpha', { x: 3, y: 1 }],
                ['B', { x: 0, y: 0 }]
            ]);
            // The edit goes along, for the copies of the shortcut in the other layout
            expect(vi.mocked(context.saveLayout).mock.calls[0][1]).toMatchObject({
                before: { id: 'a', name: 'A' },
                after: { id: 'a', name: 'Alpha' }
            });
        });
    });
});

describe('weather widget', () => {
    const location = { name: 'Paris, Île-de-France, France', latitude: 48.85, longitude: 2.35 };
    const forecast = {
        current: { temperature_2m: 20, weathercode: 0, windspeed_10m: 12 },
        daily: {
            temperature_2m_max: [25, 26, 27, 28, 29],
            temperature_2m_min: [15, 16, 17, 18, 19],
            weathercode: [0, 2, 61, 71, 95],
            time: ['2025-06-02', '2025-06-03', '2025-06-04', '2025-06-05', '2025-06-06'],
            sunrise: ['2025-06-02T05:50', '2025-06-03T05:50', '2025-06-04T05:50', '2025-06-05T05:50', '2025-06-06T05:50'],
            sunset: ['2025-06-02T21:40', '2025-06-03T21:40', '2025-06-04T21:40', '2025-06-05T21:40', '2025-06-06T21:40']
        }
    };

    it('asks for a location when none is set', () => {
        renderWithProviders(<WeatherWidget id='weather-none' />);
        expect(screen.getByText('Weather unavailable')).toBeTruthy();
        expect(screen.getByText('Please set a location in the widget settings')).toBeTruthy();
    });

    it('shows a skeleton until the forecast arrives', () => {
        renderWithProviders(<WeatherWidget id='weather-loading' config={{ location }} />);
        expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    });

    it('shows the current temperature and the five-day forecast', () => {
        setLive('weather.forecast', 'weather-data', { data: forecast });
        renderWithProviders(<WeatherWidget id='weather-data' config={{ location }} />);

        expect(screen.getByText('Paris, France')).toBeTruthy();
        expect(screen.getByText('68°F')).toBeTruthy();
        expect(screen.getByText('Mon')).toBeTruthy();
        expect(screen.getByText('Fri')).toBeTruthy();
        expect(screen.getByText('84°F')).toBeTruthy();
        // The current temperature plus one high per forecast day
        expect(screen.getAllByText(/^\d{2}°F$/)).toHaveLength(6);

        fireEvent.click(screen.getByText('Mon').parentElement!.querySelector('svg')!);
        expect(screen.getByText('Clear')).toBeTruthy();
        expect(screen.getByText('High:').parentElement).toHaveProperty('textContent', 'High: 77°F');
    });

    it('shows celsius when the unit says so', () => {
        setLive('weather.forecast', 'weather-celsius', { data: forecast });
        renderWithProviders(<WeatherWidget id='weather-celsius' config={{ location, temperatureUnit: 'celsius' }} />);

        expect(screen.getByText('20°C')).toBeTruthy();
        expect(screen.getByText('29°C')).toBeTruthy();
    });

    it('shows the error from the server with a retry button', () => {
        setLive('weather.forecast', 'weather-error', { error: 'Weather service unavailable' });
        renderWithProviders(<WeatherWidget id='weather-error' config={{ location }} />);

        expect(screen.getByText('Weather service unavailable')).toBeTruthy();
        fireEvent.click(screen.getByText('Retry'));
        expect(realtime.reconnect).toHaveBeenCalled();
    });
});
