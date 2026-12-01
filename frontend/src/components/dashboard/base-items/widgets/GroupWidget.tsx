import { DndContext, DragMoveEvent, DragStartEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import AddIcon from '@mui/icons-material/Add';
import { Box, Typography } from '@mui/material';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import shortid from 'shortid';

import { WidgetContainer } from './WidgetContainer';
import { COLORS } from '../../../../theme/styles';
import { GridPoint } from '../../../../types';
import { GroupItem } from '../../../../types/group';
import {
    addGroupItem,
    getFreeGroupCell,
    getGroupCellDragged,
    getGroupGrid,
    GroupGrid,
    layoutGroupItems,
    moveGroupItem,
} from '../../../../utils/group-grid';
import { AppShortcut } from '../apps/AppShortcut';

interface GroupWidgetProps {
    id: string;
    name: string;
    items: GroupItem[];
    onItemsChange?: (items: GroupItem[]) => void;
    onRemove?: () => void;
    onEdit?: () => void;
    onDuplicate?: () => void;
    isEditing?: boolean;
    onItemDragOut?: (itemId: string) => void;
    onItemEdit?: (itemId: string) => void;
    onItemDelete?: (itemId: string) => void;
    onItemDuplicate?: (item: GroupItem) => void;
    isHighlighted?: boolean;
    maxItems?: number | string;
    showLabel?: boolean;
    /** The cell a shortcut dragged over the group from the dashboard would land in. */
    dropCell?: GridPoint | null;
}

interface GroupShortcutProps {
    item: GroupItem;
    cell: GridPoint;
    grid: GroupGrid;
    isEditing: boolean;
    groupId: string;
    /** Off for a shortcut that was just dropped, so it does not slide in from where it started. */
    animate: boolean;
    onEdit?: (id: string) => void;
    onDelete?: (id: string) => void;
    onDuplicate?: () => void;
}

/** A drag of a shortcut inside the group. Held in a ref: the handlers outlive the render that started it. */
type Gesture = {
    id: string;
    /** The shortcuts when the drag began. Previews are always computed from it, so shifted shortcuts return when the pointer moves away. */
    snapshot: GroupItem[];
    startCell: GridPoint;
    /** Where the grid was on screen when the drag began. */
    bounds: DOMRect;
    /** What the pointer last asked for, to skip recomputing while it stays within a cell. */
    request: string;
    cell?: GridPoint;
};

// A shortcut is this tall when the group has the room, and an equal share of its height when it does not
const GROUP_ITEM_HEIGHT = 84;
// The least space between shortcuts, and between them and the edges of the group
const GROUP_ITEM_GAP = 8;
const MOVE_TRANSITION = ['left', 'top'].map(property => `${property} 180ms ease`).join(', ');

// Stands in for a shortcut dragged over the group from the dashboard, to preview where it would land
const DROP_GHOST: GroupItem = { id: 'group-drop-ghost', name: '', url: '' };

// The gap between shortcuts is padding inside their cells, so the cells tile the grid exactly
const CELL_SX = {
    position: 'absolute',
    boxSizing: 'border-box',
    padding: `${GROUP_ITEM_GAP / 2}px`,
    display: 'flex',
    alignItems: 'center',
};

// What a cell holds fills it up to the full height of a shortcut, centred in what is left over
const TILE_SX = {
    width: '100%',
    minWidth: 0,
    height: '100%',
    maxHeight: `${GROUP_ITEM_HEIGHT}px`,
};

/** The box of a cell of the group's grid, as a share of the grid. */
const getCellStyle = (cell: GridPoint, grid: GroupGrid): React.CSSProperties => ({
    left: `${(cell.x / grid.columns) * 100}%`,
    top: `${(cell.y / grid.rows) * 100}%`,
    width: `${100 / grid.columns}%`,
    height: `${100 / grid.rows}%`,
});

/**
 * One shortcut in its cell of the group's grid. In edit mode it can be dragged;
 * the group decides where it ends up.
 */
const GroupShortcut: React.FC<GroupShortcutProps> = ({
    item,
    cell,
    grid,
    isEditing,
    groupId,
    animate,
    onEdit,
    onDelete,
    onDuplicate
}) => {
    const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
        id: item.id,
        data: {
            type: 'group-item',
            originalItem: item,
            parentId: groupId
        },
        disabled: !isEditing // Only allow dragging in edit mode
    });

    // Call the parent's edit handler directly
    const handleEdit = () => {
        if (onEdit) {
            onEdit(item.id);
        }
    };

    // Call the parent's delete handler directly
    const handleDelete = () => {
        if (onDelete) {
            onDelete(item.id);
        }
    };

    // Call the parent's duplicate handler directly
    const handleDuplicate = () => {
        if (onDuplicate) {
            onDuplicate();
        }
    };

    return (
        <Box
            ref={setNodeRef}
            sx={CELL_SX}
            // Geometry changes on every pointer move, so it is set inline rather than through a generated class
            style={{
                ...getCellStyle(cell, grid),
                transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
                transition: animate && !isDragging ? MOVE_TRANSITION : 'none',
                zIndex: isDragging ? 1000 : undefined,
                opacity: isDragging ? 0.6 : undefined
            }}
            data-item-id={item.id}
            data-group-id={groupId}
            data-type='group-item'
        >
            {/* Only the shortcut itself is grabbed: the space around it in its cell still drags the group */}
            <Box
                {...(isEditing ? attributes : {})}
                {...(isEditing ? listeners : {})}
                sx={{
                    ...TILE_SX,
                    cursor: isEditing ? 'grab' : 'pointer',
                    touchAction: 'none', // Ensure touch events are captured properly on mobile
                    '&:focus-visible': { outline: 'none' }
                }}
                data-type='group-item-tile'
            >
                <WidgetContainer
                    editMode={isEditing}
                    id={item.id}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onDuplicate={handleDuplicate}
                    url={item.healthUrl || item.url}
                    healthCheckType={item.healthCheckType === 'ping' || item.healthCheckType === 'none' ? item.healthCheckType : 'http'}
                    groupItem
                >
                    <AppShortcut
                        url={item.url}
                        name={item.name}
                        iconName={item.icon || ''}
                        showLabel={item.showLabel ?? true}
                        editMode={isEditing}
                        config={{
                            isWol: item.isWol,
                            macAddress: item.macAddress,
                            broadcastAddress: item.broadcastAddress,
                            port: item.port,
                            healthUrl: item.healthUrl,
                            healthCheckType: item.healthCheckType
                        }}
                    />
                </WidgetContainer>
            </Box>
        </Box>
    );
};

/**
 * A group of shortcuts: a small dashboard of its own. Its layout sets the
 * columns and rows of a grid and each shortcut sits in the cell the user put it
 * in. The grid never changes shape: its cells shrink with the group, so no
 * shortcut is ever pushed out of sight.
 */
const GroupWidget: React.FC<GroupWidgetProps> = ({
    id,
    name,
    items = [],
    onItemsChange,
    onRemove,
    onEdit,
    onDuplicate,
    isEditing = false,
    onItemDragOut,
    onItemEdit,
    onItemDelete,
    onItemDuplicate,
    isHighlighted = false,
    maxItems = 3,
    showLabel = true,
    dropCell = null
}) => {
    const [activeId, setActiveId] = useState<string | null>(null);
    const [isDraggingOut, setIsDraggingOut] = useState(false);
    // The shortcuts as they would be if the drag ended now
    const [preview, setPreview] = useState<GroupItem[] | null>(null);
    // The shortcut that was just dropped: it must not animate from where it started
    const [settledId, setSettledId] = useState<string | null>(null);

    const gridRef = useRef<HTMLDivElement | null>(null);
    const gestureRef = useRef<Gesture | null>(null);

    // Add a ref to prevent duplicate execution
    const duplicationInProgress = useRef<Set<string>>(new Set());

    // Detect mobile devices
    const isMobile = useMemo(() => {
        return (
            'ontouchstart' in window ||
            navigator.maxTouchPoints > 0 ||
            window.matchMedia('(pointer: coarse)').matches
        );
    }, []);

    // Pointer sensor configuration for better mobile support
    const sensors = useSensors(useSensor(PointerSensor, {
        activationConstraint: {
            delay: isMobile ? 100 : 0, // Prevents accidental drags
            tolerance: 5, // Ensures drag starts after small movement
        }
    }));

    // maxItems carries both the limit and the layout, e.g. 6_2x3 is six shortcuts, two per row
    const grid = useMemo(() => getGroupGrid({ maxItems }), [maxItems]);
    const MAX_ITEMS = grid.limit;

    // Groups saved before shortcuts could be placed have no cells. They are laid
    // out here in memory and get stored the first time the group is rearranged.
    const visibleItems = useMemo(() => layoutGroupItems(items, grid).slice(0, grid.limit), [items, grid]);

    const { setNodeRef: setDroppableRef, isOver } = useDroppable({
        id: `group-droppable-${id}`,
        data: {
            type: 'group-container',
            groupId: id,
            accepts: 'app-shortcut'
        }
    });

    useEffect(() => {
        if (!settledId) return;

        const timer = setTimeout(() => setSettledId(null), 200);
        return () => clearTimeout(timer);
    }, [settledId]);

    // Modified function to check if an item is clearly outside the group area (with margins)
    const isRectOutsideGroup = (activeRect: any, containerRect: any) => {
        // Check for null or undefined rects
        if (!activeRect || !containerRect) {
            return false;
        }

        // Add some margin to consider the item "inside" the group if it's near the border
        const margin = 30; // pixels

        return (
            activeRect.left > containerRect.right + margin ||
            activeRect.right < containerRect.left - margin ||
            activeRect.top > containerRect.bottom + margin ||
            activeRect.bottom < containerRect.top - margin
        );
    };

    // Tell the dashboard whether to show where a shortcut dragged out of the group would land
    const announceDragOut = (dragging: boolean, itemId: string) => {
        document.dispatchEvent(new CustomEvent('dndkit:group-item-preview', {
            detail: {
                dragging,
                itemId,
                groupId: id,
                // When dragged out, the item gets a new ID in the handleItemDragOut function
                // to prevent conflicts, but for the preview we use the current ID
                ...(dragging && { position: 'next', item: items.find(i => i.id === itemId) })
            }
        }));
    };

    // Follows the pointer: over the group the shortcut is being moved to a cell, clearly outside it is being dragged out
    const handleDragMove = (event: DragMoveEvent) => {
        const { active, delta } = event;

        // Only proceed if we're dragging a group item
        if (active?.data?.current?.type !== 'group-item') return;

        // Get the group container element
        const groupContainer = document.querySelector(`[data-group-id="${id}"][data-type="group-container"]`);
        if (!groupContainer) return;

        // Get the positions
        const containerRect = groupContainer.getBoundingClientRect();
        const activeRect = active.rect.current.translated;

        // Add null check for activeRect
        if (!activeRect) return;

        // Check if the active item is clearly outside the group container
        const isOutside = isRectOutsideGroup(activeRect, containerRect);

        // Only update state if it changed
        if (isOutside !== isDraggingOut) {
            setIsDraggingOut(isOutside);
            announceDragOut(isOutside, active.id.toString());
        }

        const gesture = gestureRef.current;
        if (!gesture) return;

        if (isOutside) {
            // The shortcut is about to leave the group: put the others back
            if (gesture.request !== 'out') {
                gesture.request = 'out';
                gesture.cell = undefined;
                setPreview(null);
            }
            return;
        }

        const cell = getGroupCellDragged(gesture.startCell, delta, gesture.bounds, grid);
        const request = cell ? `${cell.x},${cell.y}` : '';

        if (cell && request !== gesture.request) {
            gesture.request = request;
            gesture.cell = cell;
            setPreview(moveGroupItem(gesture.snapshot, gesture.id, cell, grid));
        }
    };

    const endGesture = (): Gesture | null => {
        const gesture = gestureRef.current;

        gestureRef.current = null;
        setPreview(null);
        setActiveId(null);
        setIsDraggingOut(false);

        // Always hide the dashboard's preview
        announceDragOut(false, activeId || '');

        // Restore normal scrolling on mobile - enhanced cleanup
        if (isMobile) {
            document.body.style.overflow = '';
            // Also force removal of any touch event listeners that might be stuck
            const noop = () => {};
            document.removeEventListener('touchmove', noop);

            // Force restore scrolling with a small delay to ensure it takes effect
            setTimeout(() => {
                if (document.body.style.overflow === 'hidden') {
                    document.body.style.overflow = '';
                }
            }, 50);
        }

        return gesture;
    };

    const handleDragEnd = () => {
        const wasDraggingOut = isDraggingOut;
        const draggedId = activeId;
        const gesture = endGesture();

        if (wasDraggingOut) {
            // When the item is dragged out, it will get a new ID to prevent conflicts
            // The onItemDragOut callback will handle moving the item to the dashboard
            if (draggedId && onItemDragOut) {
                onItemDragOut(draggedId);
            }
            return;
        }

        if (gesture?.cell && onItemsChange) {
            const movedItems = moveGroupItem(items, gesture.id, gesture.cell, grid);

            setSettledId(gesture.id);
            // Dropped where it already was, with every cell already stored: nothing to save
            if (movedItems.some((item, index) => item !== items[index])) {
                onItemsChange(movedItems);
            }
        }
    };

    const handleDragCancel = () => {
        endGesture();
    };

    // Handle item edit - Convert group item to dashboard item for edit form
    const handleItemEdit = useCallback((itemId: string) => {
        // Find the item in the group
        const foundItem = items.find(item => item.id === itemId);
        if (!foundItem) {
            console.error('Could not find item to edit');
            return;
        }

        // Pass to parent for editing
        if (onItemEdit) {
            onItemEdit(itemId);
        } else {
            // If no external handler, use the group's edit function
            onEdit?.();
        }
    }, [items, onItemEdit, onEdit]);

    // Handle item delete with confirmation
    const handleItemDelete = useCallback((itemId: string) => {
        // Find the item in the group
        const foundItem = items.find(item => item.id === itemId);
        if (!foundItem) {
            console.error('Could not find item to delete');
            return;
        }

        // Directly call the external delete handler if available
        if (onItemDelete) {
            onItemDelete(itemId);
        } else {
            // If no external handler, just update the items list
            const updatedItems = items.filter(item => item.id !== itemId);
            if (onItemsChange) {
                onItemsChange(updatedItems);
            }
        }
    }, [items, onItemsChange, onItemDelete]);

    // Cleanup effects for mobile
    useEffect(() => {
        // Cleanup function to ensure we don't leave lingering event listeners
        return () => {
            if (isMobile) {
                // Always restore scrolling when component unmounts or dependencies change
                document.body.style.overflow = '';

                // Remove any lingering touch event handlers more thoroughly
                const noop = () => {};
                document.removeEventListener('touchmove', noop);
                document.removeEventListener('touchstart', noop);
                document.removeEventListener('touchend', noop);
            }
        };
    }, [isMobile]);

    // Add handler for drag start
    const handleDragStart = (event: DragStartEvent) => {
        const { active } = event;
        const draggedId = active.id.toString();
        const startCell = visibleItems.find(item => item.id === draggedId)?.cell;
        const bounds = gridRef.current?.getBoundingClientRect();

        setActiveId(draggedId);
        gestureRef.current = startCell && bounds
            ? { id: draggedId, snapshot: visibleItems, startCell, bounds, request: '' }
            : null;

        // For mobile: ensure all document touchmove events are captured
        if (isMobile) {
            // This prevents the page from scrolling during drag on mobile
            document.body.style.overflow = 'hidden';

            // Prevent default behavior for touch events
            const preventDefaultTouchMove = (e: TouchEvent) => {
                if (activeId && e.cancelable) {
                    e.preventDefault();
                }
            };

            document.addEventListener('touchmove', preventDefaultTouchMove, { passive: false });

            // More robust cleanup that works even when dragging out of group
            const cleanup = () => {
                document.body.style.overflow = '';
                document.removeEventListener('touchmove', preventDefaultTouchMove);
                document.removeEventListener('dragend', cleanup);
                document.removeEventListener('pointerup', cleanup);
                document.removeEventListener('touchend', cleanup);
            };

            // Listen for multiple end events to ensure cleanup happens
            document.addEventListener('dragend', cleanup, { once: true });
            document.addEventListener('pointerup', cleanup, { once: true });
            document.addEventListener('touchend', cleanup, { once: true });

            // Add a failsafe timeout to restore scrolling
            setTimeout(() => {
                if (document.body.style.overflow === 'hidden') {
                    console.log('GroupWidget: Failsafe scroll restore triggered');
                    cleanup();
                }
            }, 5000);
        }
    };

    const handleItemDuplicate = (item: GroupItem) => {
        // Prevent double execution
        const duplicateKey = `${id}-${item.id}`;
        if (duplicationInProgress.current.has(duplicateKey)) {
            console.log('Duplication already in progress, ignoring');
            return;
        }

        duplicationInProgress.current.add(duplicateKey);

        // Clear the flag after a short delay to allow the operation to complete
        setTimeout(() => {
            duplicationInProgress.current.delete(duplicateKey);
        }, 1000);

        // Create a duplicate with a new ID using timestamp for uniqueness
        const groupItemId = `group-${shortid.generate()}-${Date.now()}`;

        const duplicatedItem: GroupItem = {
            ...JSON.parse(JSON.stringify(item)), // Deep clone
            id: groupItemId // Extra-unique ID for group items
        };

        // Check if group is at capacity
        if (items.length >= MAX_ITEMS) {
            // Send to parent handler for adding to dashboard
            if (onItemDuplicate) {
                onItemDuplicate(duplicatedItem);
            }
        } else if (onItemsChange) {
            // The copy takes a free cell of its own within the group
            onItemsChange(addGroupItem(items, duplicatedItem, grid));
        }
    };

    const hasRoom = visibleItems.length < MAX_ITEMS;

    // Making room for a shortcut dragged over the group from the dashboard
    const dropPreview = useMemo(
        () => (dropCell && hasRoom ? addGroupItem(visibleItems, DROP_GHOST, grid, dropCell) : null),
        [dropCell, hasRoom, visibleItems, grid]
    );
    const shownItems = preview ?? dropPreview ?? visibleItems;
    const shownCells = new Map(shownItems.map(item => [item.id, item.cell]));

    // Where the shortcut being dragged will land
    const landingCell = preview && activeId && !isDraggingOut
        ? shownCells.get(activeId)
        : shownCells.get(DROP_GHOST.id);
    // Not while a shortcut is being dragged: the cell it left is not on offer
    const addSlotCell = hasRoom && isEditing && !activeId ? getFreeGroupCell(shownItems, grid) : null;

    return (
        <WidgetContainer
            editMode={isEditing}
            id={id}
            onEdit={onEdit}
            onDelete={onRemove}
            onDuplicate={undefined}
            isHighlighted={isHighlighted}
        >
            <DndContext
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
                onDragMove={handleDragMove}
                sensors={sensors}
                autoScroll={false} // Disable auto-scrolling to prevent issues
                modifiers={[]} // No modifiers needed for this simple drag case
            >
                <Box
                    ref={setDroppableRef}
                    sx={{
                        width: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 0.5,
                        p: 1.5,
                        pt: 0.5,
                        borderRadius: '8px',
                        overflow: 'hidden',
                        height: '100%',
                        minHeight: 0,
                        boxSizing: 'border-box'
                    }}
                    data-type='group-container'
                    data-id={id}
                    data-group-id={id}
                    data-accepts='app-shortcut'
                    data-droppable='true'
                >
                    {/* Group Title - Only show if showLabel is true */}
                    {showLabel && (
                        <Typography
                            variant='subtitle1'
                            sx={{
                                px: 1,
                                pt: 0.5,
                                pb: 0.5,
                                fontWeight: 500,
                                fontSize: '1rem',
                                lineHeight: 1.2,
                                height: '2rem',
                                flexShrink: 0,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                            }}
                        >
                            {name}
                        </Typography>
                    )}

                    {/* The room the shortcuts have */}
                    <Box sx={{ flex: 1, minHeight: 0, position: 'relative' }}>
                        {/* The grid: height the room has to spare is shared out as equal gaps above, between and
                            below the rows. Each row holds one gap, half on either side of its shortcut, so the
                            grid is one gap short of the room and centred in it. With none to spare it fills the room. */}
                        <Box
                            ref={gridRef}
                            data-type='group-items'
                            data-group-id={id}
                            sx={{
                                position: 'absolute',
                                inset: `${GROUP_ITEM_GAP / 2}px`,
                                margin: 'auto',
                                maxHeight: `calc((100% + ${GROUP_ITEM_HEIGHT}px) * ${grid.rows} / ${grid.rows + 1})`
                            }}
                        >
                            {landingCell && (
                                <Box sx={CELL_SX} style={getCellStyle(landingCell, grid)} data-type='group-drop-cell'>
                                    <Box
                                        sx={{
                                            ...TILE_SX,
                                            boxSizing: 'border-box',
                                            border: `2px dashed ${COLORS.LIGHT_GRAY_HOVER}`,
                                            borderRadius: 2,
                                            backgroundColor: 'rgba(255, 255, 255, 0.06)'
                                        }}
                                    />
                                </Box>
                            )}

                            {visibleItems.map((item) => {
                                // The dragged shortcut stays in its cell and follows the pointer by transform
                                const cell = (item.id === activeId ? undefined : shownCells.get(item.id)) ?? item.cell;

                                return cell && (
                                    <GroupShortcut
                                        key={item.id}
                                        item={item}
                                        cell={cell}
                                        grid={grid}
                                        isEditing={isEditing}
                                        groupId={id}
                                        animate={item.id !== settledId}
                                        onEdit={handleItemEdit}
                                        onDelete={handleItemDelete}
                                        onDuplicate={() => handleItemDuplicate(item)}
                                    />
                                );
                            })}

                            {/* Add Button */}
                            {addSlotCell && (
                                <Box sx={CELL_SX} style={getCellStyle(addSlotCell, grid)} data-type='group-add-slot'>
                                    <Box
                                        sx={{
                                            ...TILE_SX,
                                            boxSizing: 'border-box',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            border: '1px dashed rgba(255, 255, 255, 0.3)',
                                            borderRadius: '8px',
                                            cursor: 'pointer',
                                            '&:hover': {
                                                borderColor: 'rgba(255, 255, 255, 0.5)',
                                                backgroundColor: 'rgba(255, 255, 255, 0.05)'
                                            }
                                        }}
                                        title='Edit group to add items'
                                    >
                                        <AddIcon fontSize='medium' />
                                    </Box>
                                </Box>
                            )}
                        </Box>
                    </Box>
                </Box>
            </DndContext>
        </WidgetContainer>
    );
};

export default GroupWidget;
