import { Grid2 as Grid } from '@mui/material';
import { UseFormReturn } from 'react-hook-form';
import { CheckboxElement, SelectElement, TextFieldElement } from 'react-hook-form-mui';

import { COLORS } from '../../../theme/styles';
import { theme } from '../../../theme/theme';
import { UPTIME_SORTS } from '../../../utils/uptime';
import { FormValues } from '../AddEditForm/types';

interface UptimeWidgetConfigProps {
    formContext: UseFormReturn<FormValues>;
}

const checkboxSx = {
    ml: 1,
    color: 'white',
    '& .MuiSvgIcon-root': { fontSize: 30 }
};

const sortOptions = Object.entries(UPTIME_SORTS).map(([id, { label }]) => ({ id, label }));

const selectSx = {
    '& .MuiOutlinedInput-root': {
        '& fieldset': { borderColor: theme.palette.text.primary },
        '.MuiSvgIcon-root ': { fill: theme.palette.text.primary },
        '&:hover fieldset': { borderColor: 'primary.main' },
        '&.Mui-focused fieldset': { borderColor: 'primary.main' },
    },
    width: '100%',
    '& .MuiMenuItem-root:hover': { backgroundColor: `${COLORS.LIGHT_GRAY_HOVER} !important` },
    '& .MuiMenuItem-root.Mui-selected, & .MuiMenuItem-root.Mui-selected:hover': {
        backgroundColor: 'primary.main !important',
        color: 'white',
    }
};

// The services themselves are not chosen here: the widget lists the shortcuts of the dashboard that have a health check
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const UptimeWidgetConfig = ({ formContext }: UptimeWidgetConfigProps) => (
    <Grid container spacing={2} direction='column'>
        <Grid>
            <TextFieldElement
                name='uptimeName'
                label='Display Name'
                placeholder='Uptime'
                fullWidth
                sx={{
                    '& .MuiInputLabel-root': {
                        color: 'white',
                    },
                    '& .MuiOutlinedInput-root': {
                        color: 'white',
                        '& fieldset': {
                            borderColor: 'rgba(255, 255, 255, 0.23)',
                        },
                        '&:hover fieldset': {
                            borderColor: 'rgba(255, 255, 255, 0.5)',
                        },
                        '&.Mui-focused fieldset': {
                            borderColor: 'primary.main',
                        },
                    },
                }}
            />
        </Grid>
        <Grid>
            <SelectElement
                name='uptimeSort'
                label='Sort By'
                options={sortOptions}
                sx={selectSx}
                slotProps={{ inputLabel: { style: { color: theme.palette.text.primary } } }}
            />
        </Grid>
        <Grid>
            <CheckboxElement label='Show Label' name='showLabel' sx={checkboxSx} />
        </Grid>
        <Grid>
            <CheckboxElement label='Show Response Time' name='showResponseTime' sx={checkboxSx} />
        </Grid>
    </Grid>
);
