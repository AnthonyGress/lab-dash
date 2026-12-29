import { Grid2 as Grid } from '@mui/material';
import { UseFormReturn } from 'react-hook-form';
import { CheckboxElement, TextFieldElement } from 'react-hook-form-mui';

import { useIsMobile } from '../../../hooks/useIsMobile';
import { theme } from '../../../theme/theme';
import { FormValues } from '../AddEditForm/types';

interface VestigoWidgetConfigProps {
    formContext: UseFormReturn<FormValues>;
}

const checkboxSx = {
    ml: 1,
    color: 'white',
    '& .MuiSvgIcon-root': { fontSize: 30 }
};

export const VestigoWidgetConfig = ({ formContext }: VestigoWidgetConfigProps) => {
    const isMobile = useIsMobile();

    const textFieldSx = {
        width: '100%',
        minWidth: isMobile ? '65vw' : '20vw',
        '& .MuiOutlinedInput-root': {
            '& fieldset': {
                borderColor: 'text.primary',
            },
            '&:hover fieldset': { borderColor: 'primary.main' },
            '&.Mui-focused fieldset': { borderColor: 'primary.main', },
        },
    };
    const inputLabel = { style: { color: theme.palette.text.primary } };

    return (
        <>
            <Grid sx={{ width: '100%', mb: 2 }}>
                <TextFieldElement
                    name='vestigoHost'
                    label='Vestigo Host'
                    variant='outlined'
                    fullWidth
                    autoComplete='off'
                    required
                    sx={textFieldSx}
                    slotProps={{ inputLabel }}
                />
            </Grid>
            <Grid sx={{ width: '100%', mb: 2 }}>
                <TextFieldElement
                    name='vestigoPort'
                    label='Port'
                    variant='outlined'
                    placeholder='7720'
                    fullWidth
                    autoComplete='off'
                    required
                    sx={textFieldSx}
                    slotProps={{ inputLabel }}
                />
            </Grid>
            <Grid sx={{ width: '100%', mb: 2 }}>
                <TextFieldElement
                    name='vestigoName'
                    label='Display Name'
                    variant='outlined'
                    placeholder='Vestigo'
                    fullWidth
                    sx={textFieldSx}
                    slotProps={{ inputLabel }}
                />
            </Grid>
            <Grid sx={{ width: '100%', mb: 2 }}>
                <TextFieldElement
                    name='vestigoApiToken'
                    label='API Token'
                    type='password'
                    variant='outlined'
                    fullWidth
                    autoComplete='off'
                    helperText='Settings > TV, calendar & API tokens in Vestigo. Read-only is enough. Leave empty if Vestigo has no password'
                    sx={textFieldSx}
                    slotProps={{
                        inputLabel,
                        formHelperText: { style: { color: 'rgba(255, 255, 255, 0.7)' } }
                    }}
                />
            </Grid>
            <Grid sx={{ width: '100%' }}>
                <CheckboxElement
                    label='Use SSL'
                    name='vestigoSsl'
                    checked={formContext.watch('vestigoSsl')}
                    sx={checkboxSx}
                />
            </Grid>
            <Grid sx={{ width: '100%' }}>
                <CheckboxElement
                    label='Show Name'
                    name='showLabel'
                    checked={formContext.watch('showLabel')}
                    sx={checkboxSx}
                />
            </Grid>
        </>
    );
};
