import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import SortIcon from '@mui/icons-material/Sort';
import { IconButton, Menu, MenuItem, Tooltip } from '@mui/material';
import { useState } from 'react';

import { SortDirection, UPTIME_SORTS, UptimeSort } from '../../../../utils/uptime';

type Props = {
    sort: UptimeSort;
    direction: SortDirection;
    editMode: boolean;
    onChange: (sort: UptimeSort, direction: SortDirection) => void;
};

/** Width of the icon buttons in the corner of a widget */
export const CORNER_BUTTON_SIZE = 40;

/**
 * Picks the order of the Uptime widget; picking the current one again reverses it. Sits in the corner of the card, or beside its edit menu while that is there.
 */
export const UptimeSortMenu = ({ sort, direction, editMode, onChange }: Props) => {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const DirectionIcon = direction === 'desc' ? ArrowDownwardIcon : ArrowUpwardIcon;

    const pick = (option: UptimeSort) => {
        setAnchor(null);
        if (option !== sort) onChange(option, 'asc');
        else if (UPTIME_SORTS[option].compare) onChange(option, direction === 'desc' ? 'asc' : 'desc');
    };

    return (
        // A press on the button must not start a drag of the widget
        <div onPointerDownCapture={event => event.stopPropagation()}>
            <Tooltip title={`Sort: ${UPTIME_SORTS[sort].label}`} arrow placement='top'>
                <IconButton
                    aria-label='Sort services'
                    aria-haspopup='menu'
                    aria-expanded={Boolean(anchor)}
                    onClick={event => setAnchor(event.currentTarget)}
                    sx={{
                        position: 'absolute',
                        top: 0,
                        right: editMode ? CORNER_BUTTON_SIZE : 0,
                        width: CORNER_BUTTON_SIZE,
                        height: CORNER_BUTTON_SIZE,
                        zIndex: 99
                    }}
                >
                    <SortIcon sx={{ color: 'text.primary' }} />
                </IconButton>
            </Tooltip>
            <Menu
                anchorEl={anchor}
                open={Boolean(anchor)}
                onClose={() => setAnchor(null)}
                sx={{
                    '& .MuiPaper-root': {
                        bgcolor: '#2A2A2A',
                        color: 'white',
                        borderRadius: 1,
                        boxShadow: 4
                    }
                }}
            >
                {(Object.keys(UPTIME_SORTS) as UptimeSort[]).map(option => (
                    <MenuItem
                        key={option}
                        selected={option === sort}
                        onClick={() => pick(option)}
                        sx={{ py: 1, display: 'flex', justifyContent: 'space-between', gap: 2 }}
                    >
                        {UPTIME_SORTS[option].label}
                        {option === sort && UPTIME_SORTS[option].compare && (
                            <DirectionIcon
                                titleAccess={direction === 'desc' ? 'descending' : 'ascending'}
                                sx={{ fontSize: 18 }}
                            />
                        )}
                    </MenuItem>
                ))}
            </Menu>
        </div>
    );
};
