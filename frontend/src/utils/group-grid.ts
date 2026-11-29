import { DashboardItem, GridPoint } from '../types';
import { GroupItem } from '../types/group';

/**
 * Layout maths for the shortcuts inside a group. A group is a small dashboard
 * of its own: a grid with the columns and rows of its layout, one shortcut to
 * a cell, each wherever the user put it. It follows the dashboard's rules:
 * shortcuts never overlap, one moved onto another shifts it and the ones after
 * it right, and on to the start of the next row at the right edge. Gaps are
 * allowed and kept.
 *
 * Unlike the dashboard a group cannot grow. When there is no free cell after
 * the one a shortcut is moved to, the shortcuts before it shift back instead.
 */

export type GroupGrid = {
    columns: number;
    rows: number;
    /** How many shortcuts the group holds. Never more than it has cells. */
    limit: number;
};

/** Where on screen a grid is drawn. */
type Bounds = {
    left: number;
    top: number;
    width: number;
    height: number;
};

/**
 * The grid of a group, from `maxItems`: a number, or a number with a layout
 * such as `8_4x2` for eight shortcuts, four to a row. A bare number has no
 * layout and gets three to a row, as groups saved before layouts existed
 * always had.
 */
export const getGroupGrid = (config: DashboardItem['config']): GroupGrid => {
    const count = Number.parseInt(String(config?.maxItems ?? ''), 10);
    const limit = Number.isFinite(count) && count > 0 ? count : 3;
    const layout = /^\d+_(\d+)x\d+$/.exec(String(config?.maxItems ?? ''));
    const columns = (layout && Number.parseInt(layout[1], 10)) || 3;

    return { columns, rows: Math.ceil(limit / columns), limit };
};

// Cells are numbered in reading order: left to right, then top to bottom
const toIndex = (cell: GridPoint, grid: GroupGrid): number => cell.y * grid.columns + cell.x;

const toCell = (index: number, grid: GroupGrid): GridPoint => ({
    x: index % grid.columns,
    y: Math.floor(index / grid.columns),
});

const clamp = (value: number, maximum: number): number => Math.min(Math.max(value, 0), maximum);

const clampCell = (cell: GridPoint, grid: GroupGrid): GridPoint => ({
    x: clamp(cell.x, grid.columns - 1),
    y: clamp(cell.y, grid.rows - 1),
});

/** Stored cells are untrusted, and stop fitting when the group's layout is changed. */
const readIndex = (item: GroupItem, grid: GroupGrid): number | null => {
    const cell: Partial<GridPoint> | undefined = item.cell;
    const fits = cell !== undefined && cell !== null &&
        Number.isInteger(cell.x) && Number.isInteger(cell.y) &&
        cell.x! >= 0 && cell.x! < grid.columns &&
        cell.y! >= 0 && cell.y! < grid.rows;

    return fits ? toIndex(cell as GridPoint, grid) : null;
};

const withIndex = (item: GroupItem, index: number, grid: GroupGrid): GroupItem => {
    const cell = toCell(index, grid);

    // Unchanged shortcuts keep their identity so React can skip re-rendering them
    return item.cell?.x === cell.x && item.cell?.y === cell.y ? item : { ...item, cell };
};

/**
 * Gives every shortcut the group shows a cell of its own. A shortcut keeps the
 * cell it has. One without a valid cell, or whose cell is taken, gets the first
 * free one: groups saved before shortcuts could be placed are laid out in list
 * order. Shortcuts past the group's limit are not shown and are left alone.
 */
export const layoutGroupItems = (items: GroupItem[], grid: GroupGrid): GroupItem[] => {
    const shown = items.slice(0, grid.limit);
    const taken = new Set<number>();
    const indexes = shown.map(item => {
        const index = readIndex(item, grid);

        if (index === null || taken.has(index)) {
            return null;
        }
        taken.add(index);
        return index;
    });
    let free = 0;

    return items.map((item, position) => {
        if (position >= shown.length) {
            return item;
        }

        let index = indexes[position];

        if (index === null) {
            while (taken.has(free)) {
                free += 1;
            }
            index = free;
            taken.add(index);
        }

        return withIndex(item, index, grid);
    });
};

/**
 * Moves a shortcut to a cell. A shortcut already there shifts right with the
 * ones after it, as far as the first free cell, wrapping to the start of the
 * next row at the right edge. With no free cell left after it, the shortcuts
 * before it shift back instead. Everything else stays where it is.
 */
export const moveGroupItem = (items: GroupItem[], id: string, cell: GridPoint, grid: GroupGrid): GroupItem[] => {
    const layout = layoutGroupItems(items, grid);
    const shown = layout.slice(0, grid.limit);
    const moved = shown.find(item => item.id === id);

    if (!moved) {
        return layout;
    }

    const target = toIndex(clampCell(cell, grid), grid);
    // Laid out above, so every shortcut shown has a cell
    const occupants = new Map(shown.filter(item => item !== moved).map(item => [toIndex(item.cell!, grid), item]));
    const indexes = new Map<GroupItem, number>([[moved, target]]);

    if (occupants.has(target)) {
        const cellCount = grid.columns * grid.rows;
        let free = target + 1;

        while (free < cellCount && occupants.has(free)) {
            free += 1;
        }

        if (free < cellCount) {
            for (let index = target; index < free; index += 1) {
                indexes.set(occupants.get(index)!, index + 1);
            }
        } else {
            // The cell the shortcut left is free, so there is always one on this side
            free = target - 1;
            while (free >= 0 && occupants.has(free)) {
                free -= 1;
            }
            for (let index = Math.max(free, 0) + 1; index <= target; index += 1) {
                indexes.set(occupants.get(index)!, index - 1);
            }
        }
    }

    return layout.map(item => {
        const index = indexes.get(item);
        return index === undefined ? item : withIndex(item, index, grid);
    });
};

/**
 * Adds a shortcut to the group: at the given cell, making room for it as a
 * move there would, or else in the first free cell. Any cell it had before
 * means nothing here. The caller makes sure the group is not full.
 */
export const addGroupItem = (items: GroupItem[], item: GroupItem, grid: GroupGrid, cell?: GridPoint | null): GroupItem[] => {
    const joining: GroupItem = { ...item };
    delete joining.cell;

    const layout = layoutGroupItems([...layoutGroupItems(items, grid), joining], grid);

    return cell ? moveGroupItem(layout, item.id, cell, grid) : layout;
};

/** The first cell without a shortcut, in reading order. None when every cell is taken. */
export const getFreeGroupCell = (items: GroupItem[], grid: GroupGrid): GridPoint | null => {
    const taken = new Set(layoutGroupItems(items, grid).slice(0, grid.limit).map(item => toIndex(item.cell!, grid)));

    for (let index = 0; index < grid.columns * grid.rows; index += 1) {
        if (!taken.has(index)) {
            return toCell(index, grid);
        }
    }

    return null;
};

/** The cell under a point on screen, or the nearest one. None while the grid has no size to measure. */
export const getGroupCellAt = (bounds: Bounds, point: GridPoint, grid: GroupGrid): GridPoint | null => {
    if (!(bounds.width > 0 && bounds.height > 0)) {
        return null;
    }

    return clampCell({
        x: Math.floor((point.x - bounds.left) / (bounds.width / grid.columns)),
        y: Math.floor((point.y - bounds.top) / (bounds.height / grid.rows)),
    }, grid);
};

/** The cell a shortcut dragged by a distance on screen from its own cell is over. */
export const getGroupCellDragged = (start: GridPoint, delta: GridPoint, bounds: Bounds, grid: GroupGrid): GridPoint | null => {
    if (!(bounds.width > 0 && bounds.height > 0)) {
        return null;
    }

    return clampCell({
        x: start.x + Math.round(delta.x / (bounds.width / grid.columns)),
        y: start.y + Math.round(delta.y / (bounds.height / grid.rows)),
    }, grid);
};
