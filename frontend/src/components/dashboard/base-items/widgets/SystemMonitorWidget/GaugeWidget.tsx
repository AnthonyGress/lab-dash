import { Box, Skeleton, Typography } from '@mui/material';
import { Gauge, gaugeClasses } from '@mui/x-charts/Gauge';
import React, { ReactNode } from 'react';

import { useIsMobile } from '../../../../../hooks/useIsMobile';
import { theme } from '../../../../../theme/theme';

interface GaugeWidgetProps {
  value: number; // The gauge value
  title: string;
  size?: number;
  temperature?: boolean;
  isFahrenheit?: boolean;
  total?: number;
  suffix?: string;
  customContent?: ReactNode;
  isDualWidget?: boolean;
}

// Responsive width and height of a gauge: smaller on mobile and smaller still in dual widgets
const getGaugeSizing = (isDualWidget?: boolean) => ({
    width: {
        xs: isDualWidget ? 90 : 108,
        sm: 100,
        md: 108,
        xl: 135
    },
    height: {
        xs: isDualWidget ? 110 : 135,
        sm: 120,
        md: 130,
        xl: 135
    }
});

// The chart keeps this much room around the arc
const GAUGE_MARGIN = 10;
// Height of the arc in radii: a full radius above the centre, and down to the ends of the arc 150° round below it
const GAUGE_ARC_HEIGHT = 1 + Math.cos(Math.PI / 6);

/** An arc in the place and size of a gauge, for while its first reading is on the way */
export const GaugeSkeleton = ({ isDualWidget }: { isDualWidget?: boolean }) => {
    const { width, height } = getGaugeSizing(isDualWidget);
    const breakpoints = Object.keys(width) as (keyof typeof width)[];
    // The arc is as wide as the chart allows and sits in the middle of its height
    const diameter = Object.fromEntries(breakpoints.map(key => [key, width[key] - GAUGE_MARGIN * 2]));
    const top = Object.fromEntries(breakpoints.map(key => [key, `${(height[key] - (diameter[key] / 2) * GAUGE_ARC_HEIGHT) / 2}px`]));

    return (
        <Box sx={{ width, height, display: 'inline-flex', alignItems: 'flex-start', justifyContent: 'center' }}>
            <Skeleton
                variant='circular'
                sx={{
                    width: diameter,
                    height: diameter,
                    mt: top,
                    // Leaves the ring of the gauge, a fifth of the radius thick, open at the bottom between its two ends
                    mask: 'radial-gradient(closest-side, transparent 79%, #000 80%), conic-gradient(from 150deg, transparent 60deg, #000 60deg)',
                    maskComposite: 'intersect'
                }}
            />
        </Box>
    );
};

export const GaugeWidget: React.FC<GaugeWidgetProps> = ({
    value,
    title,
    size,
    temperature,
    isFahrenheit,
    total,
    suffix,
    customContent,
    isDualWidget
}) => {
    const isMobile = useIsMobile();

    // Calculate the maximum value for temperature gauge based on the unit
    const maxValue = temperature
        ? (isFahrenheit ? 212 : 100) // Max temp: 212°F or 100°C
        : (total ? total : 100);     // Default max for non-temperature gauges

    // Determine the suffix to display
    const displaySuffix = (): string => {
        if (suffix) return suffix;
        if (temperature) return isFahrenheit ? '°F' : '°C';
        return '%';
    };

    const gaugeSizing = getGaugeSizing(isDualWidget);

    return (
        <Box position='relative' display='inline-flex'>
            {/* Gauge Chart */}
            <Gauge
                value={value}
                valueMax={maxValue}
                startAngle={-150}
                endAngle={150}
                cornerRadius='50%'
                sx={
                    { '& .MuiGauge-valueText': { display: 'none' },
                        [`& .${gaugeClasses.valueArc}`]: {
                            fill: 'primary.main',
                        },
                        [`& .${gaugeClasses.referenceArc}`]: {
                            fill: theme.palette.text.disabled,
                        },
                        ...gaugeSizing,
                        pointerEvents: 'none',
                        touchAction: 'none',
                    }
                }
            />
            {/* Center Content */}
            <Box
                position='absolute'
                top='50%'
                left='50%'
                sx={{
                    transform: 'translate(-50%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'column',
                }}
            >
                {customContent ? (
                    customContent
                ) : (
                    <Typography
                        fontSize={{
                            xs: isDualWidget ? 18 : 20,
                            sm: 17,
                            md: 22,
                            lg: 20
                        }}
                        fontWeight='bold'
                    >
                        {value}{displaySuffix()}
                    </Typography>
                )}
            </Box>
            <Box
                position='absolute'
                top='86%'
                left='50%'
                sx={{
                    transform: 'translate(-50%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexDirection: 'column',
                }}
            >
                <Typography
                    fontSize={isDualWidget && isMobile ? 13 : 15}
                    fontWeight='bold'
                >
                    {title}
                </Typography>
            </Box>
        </Box>
    );
};
