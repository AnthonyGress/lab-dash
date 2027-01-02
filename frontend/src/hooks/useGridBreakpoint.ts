import { useMediaQuery } from '@mui/material';

import { theme } from '../theme/theme';
import { GridBreakpoint } from '../types';

/** The dashboard grid the screen is showing. `xs` is the mobile layout, the rest are desktop. */
export const useGridBreakpoint = (): GridBreakpoint => {
    const isXs = useMediaQuery(theme.breakpoints.down('sm'));
    const isSm = useMediaQuery(theme.breakpoints.down('md'));
    const isMd = useMediaQuery(theme.breakpoints.down('lg'));
    return isXs ? 'xs' : isSm ? 'sm' : isMd ? 'md' : 'lg';
};
