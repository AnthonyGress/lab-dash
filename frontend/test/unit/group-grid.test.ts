import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { GridPoint } from '../../src/types';
import { GroupItem } from '../../src/types/group';
import {
    addGroupItem,
    getFreeGroupCell,
    getGroupCellAt,
    getGroupCellDragged,
    getGroupGrid,
    GroupGrid,
    layoutGroupItems,
    moveGroupItem,
} from '../../src/utils/group-grid';

const WIDE: GroupGrid = { columns: 4, rows: 2, limit: 8 };

const shortcut = (id: string, cell?: GridPoint): GroupItem => ({ id, name: id, url: `http://${id}.local`, ...(cell ? { cell } : {}) });

const shortcuts = (ids: string): GroupItem[] => ids.split('').map(id => shortcut(id));

/** The group drawn as text, one line per row, `.` for an empty cell. Shortcuts are named by one letter. */
const draw = (items: GroupItem[], grid: GroupGrid = WIDE): string[] => {
    const rows = Array.from({ length: grid.rows }, () => Array.from({ length: grid.columns }, () => '.'));

    for (const item of items.slice(0, grid.limit)) {
        assert.ok(item.cell, `${item.id} has no cell`);
        assert.equal(rows[item.cell.y][item.cell.x], '.', `${item.id} shares a cell`);
        rows[item.cell.y][item.cell.x] = item.id;
    }

    return rows.map(row => row.join(''));
};

/** Shortcuts placed as drawn. */
const drawn = (rows: string[]): GroupItem[] => rows.flatMap((row, y) =>
    row.split('').flatMap((id, x) => (id === '.' ? [] : [shortcut(id, { x, y })])));

describe('the grid of a group', () => {
    it('takes its columns, rows and limit from the layout', () => {
        assert.deepEqual(getGroupGrid({ maxItems: '3' }), { columns: 3, rows: 1, limit: 3 });
        assert.deepEqual(getGroupGrid({ maxItems: '6_2x3' }), { columns: 2, rows: 3, limit: 6 });
        assert.deepEqual(getGroupGrid({ maxItems: '6_3x2' }), { columns: 3, rows: 2, limit: 6 });
        assert.deepEqual(getGroupGrid({ maxItems: '8_4x2' }), { columns: 4, rows: 2, limit: 8 });
    });

    it('gives a group without a layout three shortcuts to a row', () => {
        // Saved before layouts existed
        assert.deepEqual(getGroupGrid({ maxItems: 6 }), { columns: 3, rows: 2, limit: 6 });
        assert.deepEqual(getGroupGrid({ maxItems: 8 }), { columns: 3, rows: 3, limit: 8 });
        assert.deepEqual(getGroupGrid(undefined), { columns: 3, rows: 1, limit: 3 });
        assert.deepEqual(getGroupGrid({ maxItems: 'wide' }), { columns: 3, rows: 1, limit: 3 });
        assert.deepEqual(getGroupGrid({ maxItems: '8_0x2' }), { columns: 3, rows: 3, limit: 8 });
    });

    it('always has a cell for every shortcut it holds', () => {
        for (const maxItems of ['3', '6_2x3', '6_3x2', '8_4x2', 1, 5, 7, '9_2x2']) {
            const grid = getGroupGrid({ maxItems });
            assert.ok(grid.columns * grid.rows >= grid.limit, `${maxItems}`);
        }
    });
});

describe('laying out the shortcuts of a group', () => {
    it('places shortcuts saved without cells in list order', () => {
        assert.deepEqual(draw(layoutGroupItems(shortcuts('abcde'), WIDE)), ['abcd', 'e...']);
        assert.deepEqual(draw(layoutGroupItems(shortcuts('abc'), getGroupGrid({ maxItems: '6_2x3' })), getGroupGrid({ maxItems: '6_2x3' })), ['ab', 'c.', '..']);
    });

    it('keeps the cells shortcuts were put in, gaps included', () => {
        const items = drawn(['a..b', '.c..']);
        const layout = layoutGroupItems(items, WIDE);

        assert.deepEqual(draw(layout), ['a..b', '.c..']);
        // Nothing changed, so nothing is copied
        layout.forEach((item, index) => assert.equal(item, items[index]));
    });

    it('fills the first free cells with the shortcuts that have none', () => {
        const items = [shortcut('a', { x: 1, y: 0 }), shortcut('b'), shortcut('c', { x: 0, y: 1 }), shortcut('d')];

        assert.deepEqual(draw(layoutGroupItems(items, WIDE)), ['bad.', 'c...']);
    });

    it('moves a shortcut whose cell is taken or not a cell of this grid', () => {
        // As read from a saved config, where a cell can be anything
        const items = [
            shortcut('a', { x: 2, y: 0 }),
            shortcut('b', { x: 2, y: 0 }),
            shortcut('c', { x: 4, y: 0 }),
            shortcut('d', { x: 0, y: 2 }),
            shortcut('e', { x: -1, y: 0 }),
            shortcut('f', { x: 0.5, y: 0 }),
            { ...shortcut('g'), cell: 'top left' },
            { ...shortcut('h'), cell: null },
        ] as unknown as GroupItem[];

        // The first shortcut to claim a cell keeps it
        assert.deepEqual(draw(layoutGroupItems(items, WIDE)), ['bcad', 'efgh']);
    });

    it('fits the shortcuts again when the group is given a smaller layout', () => {
        const narrow = getGroupGrid({ maxItems: '6_2x3' });

        assert.deepEqual(draw(layoutGroupItems(drawn(['ab.c', '...d']), narrow), narrow), ['ab', 'cd', '..']);
    });

    it('leaves shortcuts past the limit of the group alone', () => {
        const small: GroupGrid = { columns: 3, rows: 1, limit: 3 };
        const items = [...shortcuts('abcd'), shortcut('e', { x: 0, y: 0 })];
        const layout = layoutGroupItems(items, small);

        assert.equal(layout.length, 5);
        assert.deepEqual(draw(layout, small), ['abc']);
        assert.equal(layout[3], items[3]);
        assert.equal(layout[4], items[4]);
    });
});

describe('moving a shortcut within a group', () => {
    const move = (rows: string[], id: string, x: number, y: number, grid: GroupGrid = WIDE) =>
        draw(moveGroupItem(drawn(rows), id, { x, y }, grid), grid);

    it('puts it in a free cell and leaves the rest where they are', () => {
        assert.deepEqual(move(['ab..', 'c...'], 'a', 3, 1), ['.b..', 'c..a']);
        assert.deepEqual(move(['ab..', 'c...'], 'c', 2, 0), ['abc.', '....']);
    });

    it('shifts the shortcut in its way right', () => {
        assert.deepEqual(move(['ab..', 'c...'], 'c', 1, 0), ['acb.', '....']);
    });

    it('shifts the shortcuts beyond that one too, as far as the first free cell', () => {
        assert.deepEqual(move(['abc.', 'de..'], 'e', 0, 0), ['eabc', 'd...']);
        // The gap takes up the push: the shortcut past it stays
        assert.deepEqual(move(['ab.c', 'd...'], 'd', 0, 0), ['dabc', '....']);
        assert.deepEqual(move(['a.bc', 'd...'], 'd', 0, 0), ['dabc', '....']);
    });

    it('wraps a shortcut pushed past the right edge to the start of the next row', () => {
        assert.deepEqual(move(['abcd', 'e...'], 'e', 2, 0), ['abec', 'd...']);
        assert.deepEqual(move(['abcd', '.e.f'], 'f', 3, 0), ['abcf', 'de..']);
    });

    it('shifts the shortcuts before it back when there is no free cell after it', () => {
        // A full group: the only free cell is the one the shortcut left
        assert.deepEqual(move(['abcd', 'efgh'], 'a', 2, 0), ['bcad', 'efgh']);
        assert.deepEqual(move(['abcd', 'efgh'], 'a', 3, 1), ['bcde', 'fgha']);
        assert.deepEqual(move(['abcd', 'efgh'], 'h', 0, 0), ['habc', 'defg']);
        // Back across the start of a row, and only as far as the nearest free cell
        assert.deepEqual(move(['a.cd', 'efgh'], 'a', 1, 1), ['.cde', 'fagh']);
        assert.deepEqual(move(['ab.d', 'efgh'], 'a', 3, 1), ['.bde', 'fgha']);
    });

    it('swaps two neighbours either way', () => {
        assert.deepEqual(move(['abcd', 'efgh'], 'b', 2, 0), ['acbd', 'efgh']);
        assert.deepEqual(move(['abcd', 'efgh'], 'c', 1, 0), ['acbd', 'efgh']);
    });

    it('keeps the shortcut inside the grid', () => {
        assert.deepEqual(move(['ab..', '....'], 'a', 9, 9), ['.b..', '...a']);
        assert.deepEqual(move(['.b..', '...a'], 'a', -3, -1), ['ab..', '....']);
    });

    it('changes nothing when the shortcut is dropped where it was', () => {
        const items = drawn(['ab..', 'c...']);
        const layout = moveGroupItem(items, 'b', { x: 1, y: 0 }, WIDE);

        layout.forEach((item, index) => assert.equal(item, items[index]));
    });

    it('lays the group out but moves nothing for a shortcut it does not show', () => {
        assert.deepEqual(draw(moveGroupItem(shortcuts('abc'), 'missing', { x: 3, y: 1 }, WIDE)), ['abc.', '....']);
    });

    it('stores the cells of a group saved without them when one of its shortcuts is moved', () => {
        const layout = moveGroupItem(shortcuts('abc'), 'a', { x: 3, y: 1 }, WIDE);

        assert.deepEqual(layout.map(item => item.cell), [{ x: 3, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 0 }]);
    });

    it('never loses or doubles up a shortcut, wherever one is moved', () => {
        for (const maxItems of ['3', '6_2x3', '6_3x2', '8_4x2']) {
            const grid = getGroupGrid({ maxItems });

            for (let count = 1; count <= grid.limit; count += 1) {
                const items = shortcuts('abcdefgh'.slice(0, count));

                for (const item of items) {
                    for (let index = 0; index < grid.columns * grid.rows; index += 1) {
                        const cell = { x: index % grid.columns, y: Math.floor(index / grid.columns) };
                        const layout = moveGroupItem(items, item.id, cell, grid);

                        // Drawing fails on a shared or missing cell
                        assert.equal(draw(layout, grid).join('').replace(/\./g, '').length, count);
                        assert.deepEqual(layout.find(moved => moved.id === item.id)?.cell, cell);
                    }
                }
            }
        }
    });
});

describe('adding a shortcut to a group', () => {
    it('puts it in the first free cell', () => {
        assert.deepEqual(draw(addGroupItem(drawn(['a.b.', '....']), shortcut('n'), WIDE)), ['anb.', '....']);
        assert.deepEqual(draw(addGroupItem([], shortcut('n'), WIDE)), ['n...', '....']);
    });

    it('puts it in the cell it was dropped on, making room as a move would', () => {
        assert.deepEqual(draw(addGroupItem(drawn(['ab..', '....']), shortcut('n'), WIDE, { x: 3, y: 1 })), ['ab..', '...n']);
        assert.deepEqual(draw(addGroupItem(drawn(['ab..', '....']), shortcut('n'), WIDE, { x: 0, y: 0 })), ['nab.', '....']);
        // No free cell after it: the ones before shift back
        assert.deepEqual(draw(addGroupItem(drawn(['.bcd', 'efgh']), shortcut('n'), WIDE, { x: 3, y: 1 })), ['bcde', 'fghn']);
    });

    it('ignores the cell the shortcut had somewhere else', () => {
        const copy = shortcut('n', { x: 0, y: 0 });
        const layout = addGroupItem(drawn(['ab..', '....']), copy, WIDE);

        assert.deepEqual(draw(layout), ['abn.', '....']);
        // The shortcut handed in is not changed
        assert.deepEqual(copy.cell, { x: 0, y: 0 });
    });

    it('stores the cells of a group saved without them', () => {
        const layout = addGroupItem(shortcuts('ab'), shortcut('n'), WIDE);

        assert.deepEqual(layout.map(item => item.cell), [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }]);
    });
});

describe('finding cells of a group', () => {
    it('finds the first free cell in reading order', () => {
        assert.deepEqual(getFreeGroupCell([], WIDE), { x: 0, y: 0 });
        assert.deepEqual(getFreeGroupCell(drawn(['ab.c', '....']), WIDE), { x: 2, y: 0 });
        assert.deepEqual(getFreeGroupCell(drawn(['abcd', '.e..']), WIDE), { x: 0, y: 1 });
        assert.equal(getFreeGroupCell(drawn(['abcd', 'efgh']), WIDE), null);
    });

    it('finds the cell under a point on screen', () => {
        // Cells are 100 wide and 80 tall
        const bounds = { left: 50, top: 20, width: 400, height: 160 };

        assert.deepEqual(getGroupCellAt(bounds, { x: 51, y: 21 }, WIDE), { x: 0, y: 0 });
        assert.deepEqual(getGroupCellAt(bounds, { x: 149, y: 99 }, WIDE), { x: 0, y: 0 });
        assert.deepEqual(getGroupCellAt(bounds, { x: 150, y: 100 }, WIDE), { x: 1, y: 1 });
        assert.deepEqual(getGroupCellAt(bounds, { x: 449, y: 179 }, WIDE), { x: 3, y: 1 });
    });

    it('takes the nearest cell for a point outside the grid', () => {
        const bounds = { left: 50, top: 20, width: 400, height: 160 };

        assert.deepEqual(getGroupCellAt(bounds, { x: 0, y: 0 }, WIDE), { x: 0, y: 0 });
        assert.deepEqual(getGroupCellAt(bounds, { x: 900, y: 900 }, WIDE), { x: 3, y: 1 });
        assert.deepEqual(getGroupCellAt(bounds, { x: 260, y: -40 }, WIDE), { x: 2, y: 0 });
    });

    it('finds the cell a shortcut has been dragged to', () => {
        const bounds = { left: 50, top: 20, width: 400, height: 160 };
        const from = { x: 1, y: 0 };

        assert.deepEqual(getGroupCellDragged(from, { x: 0, y: 0 }, bounds, WIDE), { x: 1, y: 0 });
        // Less than half a cell: still its own
        assert.deepEqual(getGroupCellDragged(from, { x: 49, y: 39 }, bounds, WIDE), { x: 1, y: 0 });
        assert.deepEqual(getGroupCellDragged(from, { x: 51, y: 41 }, bounds, WIDE), { x: 2, y: 1 });
        assert.deepEqual(getGroupCellDragged(from, { x: -120, y: 0 }, bounds, WIDE), { x: 0, y: 0 });
        // Never past the edges of the grid
        assert.deepEqual(getGroupCellDragged(from, { x: 900, y: 900 }, bounds, WIDE), { x: 3, y: 1 });
        assert.deepEqual(getGroupCellDragged(from, { x: -900, y: -900 }, bounds, WIDE), { x: 0, y: 0 });
    });

    it('finds no cell while the grid has no size', () => {
        const unmeasured = { left: 0, top: 0, width: 0, height: 0 };

        assert.equal(getGroupCellAt(unmeasured, { x: 10, y: 10 }, WIDE), null);
        assert.equal(getGroupCellDragged({ x: 0, y: 0 }, { x: 10, y: 10 }, unmeasured, WIDE), null);
    });
});
