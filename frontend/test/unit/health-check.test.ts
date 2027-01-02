import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { DashboardItem, ITEM_TYPE } from '../../src/types';
import { GroupItem } from '../../src/types/group';
import { copyHealthCheck } from '../../src/utils/health-check';

const URL = 'https://mail.test/';

const shortcut = (id: string, config?: DashboardItem['config'], url = URL): DashboardItem =>
    ({ id, label: id, type: ITEM_TYPE.APP_SHORTCUT, url, config });
const child = (id: string, extra: Partial<GroupItem> = {}): GroupItem => ({ id, name: id, url: URL, ...extra });
const group = (...items: GroupItem[]): DashboardItem =>
    ({ id: 'group', label: 'Group', type: ITEM_TYPE.GROUP_WIDGET, config: { maxItems: '3', items } });

const off = { healthCheckType: 'none' };

describe('copying a health check to the other layout', () => {
    it('turns off every copy, standalone or in a group, also under another id', () => {
        const layout = [
            shortcut('mail', { healthUrl: 'https://mail.test/up', healthCheckType: 'http', notifyOnStatusChange: true, isWol: true }),
            group(child('copy', { cell: { x: 1, y: 0 }, notifyOnStatusChange: true }), child('other', { url: 'https://other.test/' }))
        ];

        assert.deepEqual(copyHealthCheck(layout, { before: child('mail'), after: child('mail', off) }), [
            shortcut('mail', { isWol: true, ...off }),
            group(child('copy', { cell: { x: 1, y: 0 }, ...off }), child('other', { url: 'https://other.test/' }))
        ]);
    });

    it('turns the copies back on, with the new target', () => {
        const check = { healthUrl: 'mail.test', healthCheckType: 'ping' };

        assert.deepEqual(
            copyHealthCheck([shortcut('a', off), group(child('b', off))], { before: shortcut('a', off), after: shortcut('a', check) }),
            [shortcut('a', check), group(child('b', check))]
        );
    });

    it('finds the copies by the URL from before the edit', () => {
        const edit = { before: child('x'), after: child('x', { url: 'https://new.test/', ...off }) };

        assert.deepEqual(copyHealthCheck([shortcut('a')], edit), [shortcut('a', off)]);
    });

    it('leaves the layout alone when the edit did not touch the health check', () => {
        const layout = [shortcut('a', off)];

        assert.equal(copyHealthCheck(layout, { before: child('x'), after: child('x', { name: 'Renamed' }) }), layout);
    });

    it('does not take shortcuts without a URL for copies of each other', () => {
        const layout = [shortcut('a', undefined, '#'), group(child('b', { url: '#' }))];

        assert.equal(copyHealthCheck(layout, { before: child('x', { url: '#' }), after: child('x', { url: '#', ...off }) }), layout);
    });
});
