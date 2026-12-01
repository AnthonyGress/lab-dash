import { ErrorOutline } from '@mui/icons-material';
import { Box, Button, Card, CardContent, Grid2 as Grid, Skeleton, Tooltip, Typography, useMediaQuery } from '@mui/material';
import React, { useEffect, useState } from 'react';
import { BsCloudLightningRainFill } from 'react-icons/bs';
import { BsCloudSunFill } from 'react-icons/bs';
import { BsCloudSnowFill } from 'react-icons/bs';
import { BsCloudDrizzleFill } from 'react-icons/bs';
import { BsFillCloudRainFill } from 'react-icons/bs';
import { BsCloudRainHeavyFill } from 'react-icons/bs';
import { BsCloudHaze2Fill } from 'react-icons/bs';
import { BsSunFill } from 'react-icons/bs';
import { BsGeoAltFill } from 'react-icons/bs';

import { loadingProps } from './loadingProps';
import { TextSkeleton } from './WidgetSkeletons';
import { useLiveData } from '../../../../hooks/useLiveData';
import { realtime } from '../../../../realtime/socket';
import { COLORS, styles } from '../../../../theme/styles';
import { theme } from '../../../../theme/theme';

interface WeatherData {
    current: { temperature_2m: number; weathercode: number; windspeed_10m: number };
    daily: {
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        weathercode: number[];
        time: string[];
        sunrise: string[];
        sunset: string[];
    };
}

interface WeatherWidgetProps {
    id?: string;
    config?: {
        temperatureUnit?: string;
        location?: {
            name: string;
            latitude: number;
            longitude: number;
        } | null;
    };
}

const getDay = (dateString: string) => {
    if (dateString) {
        return new Date(dateString).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    }
};

const weatherDescriptions: Record<number, { description: string; icon: JSX.Element }> = {
    0: { description: 'Clear', icon: <BsSunFill style={{ fontSize: '2.4rem' }} /> },
    1: { description: 'Mostly clear', icon: <BsSunFill style={{ fontSize: '2.4rem' }}/> },
    2: { description: 'Partly cloudy', icon: <BsCloudSunFill style={{ fontSize: '2.4rem' }}/> },
    3: { description: 'Overcast', icon: <BsCloudSunFill style={{ fontSize: '2.4rem' }}/> },
    45: { description: 'Fog', icon: <BsCloudHaze2Fill style={{ fontSize: '2.4rem' }}/> },
    48: { description: 'Depositing rime fog', icon: <BsCloudHaze2Fill style={{ fontSize: '2.4rem' }}/> },
    51: { description: 'Drizzle', icon: <BsCloudDrizzleFill style={{ fontSize: '2.4rem' }}/> },
    53: { description: 'Drizzle', icon: <BsCloudDrizzleFill style={{ fontSize: '2.4rem' }}/> },
    55: { description: 'Drizzle', icon: <BsCloudDrizzleFill style={{ fontSize: '2.4rem' }}/> },
    61: { description: 'Rain', icon: <BsFillCloudRainFill style={{ fontSize: '2.4rem' }}/> },
    63: { description: 'Rain', icon: <BsFillCloudRainFill style={{ fontSize: '2.4rem' }}/> },
    65: { description: 'Heavy Rain', icon: <BsCloudRainHeavyFill style={{ fontSize: '2.4rem' }}/> },
    71: { description: 'Snow', icon: <BsCloudSnowFill style={{ fontSize: '2.4rem' }}/> },
    73: { description: 'Snow', icon: <BsCloudSnowFill style={{ fontSize: '2.4rem' }}/> },
    75: { description: 'Heavy Snow', icon: <BsCloudSnowFill style={{ fontSize: '2.4rem' }}/> },
    80: { description: 'Rain showers', icon: <BsFillCloudRainFill style={{ fontSize: '2.4rem' }}/> },
    81: { description: 'Moderate Rain Showers', icon: <BsCloudRainHeavyFill style={{ fontSize: '2.4rem' }}/> },
    82: { description: 'Heavy Rain Showers', icon: <BsCloudRainHeavyFill style={{ fontSize: '2.4rem' }}/> },
    85: { description: 'Snow showers', icon: <BsCloudSnowFill style={{ fontSize: '2.4rem' }}/> },
    95: { description: 'Thunderstorm', icon: <BsCloudLightningRainFill style={{ fontSize: '2.4rem' }}/> },
};

// As large as the weather icons, and inline like them so the line around it is as tall as theirs
const iconSkeletonSx = { display: 'inline-block', width: '2.4rem', height: '2.4rem' };

export const WeatherWidget: React.FC<WeatherWidgetProps> = ({ config, id }) => {
    const [forecastDays, setForecastDays] = useState(5);
    const [isFahrenheit, setIsFahrenheit] = useState(config?.temperatureUnit !== 'celsius');
    const [openTooltipIndex, setOpenTooltipIndex] = useState<number | null>(null);
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

    // Only use location from config, no browser geolocation fallback
    const hasLocation = Boolean(config?.location?.latitude && config?.location?.longitude);
    const locationName = config?.location?.name || null;

    // The forecast is pushed by the server, which refreshes it every 15 minutes
    const { data, error, loading: isLoading } = useLiveData<WeatherData>('weather.forecast', id, hasLocation);
    const weatherData = data ?? null;
    const errorMessage = data ? null : error ?? null;

    useEffect(() => {
        setIsFahrenheit(config?.temperatureUnit !== 'celsius');
    }, [config?.temperatureUnit]);

    // Handle tooltip clicks separately
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            // Only close tooltip if click is outside of any weather item
            const weatherItemClicked = (e.target as HTMLElement).closest('[data-weather-item]');
            if (!weatherItemClicked) {
                setOpenTooltipIndex(null);
            }
        };

        document.addEventListener('click', handleClickOutside);

        return () => {
            document.removeEventListener('click', handleClickOutside);
        };
    }, []);

    const convertTemperature = (temp: number) => (isFahrenheit ? Math.round((temp * 9) / 5 + 32) : Math.round(temp));

    const renderLocationName = () => {
        if (!locationName) return null;

        // Parse location parts from the full name
        const locationParts = locationName.split(',').map(part => part.trim());

        // Check if the first part is a US zip code (5 digits)
        const isZipCodeFirst = /^\d{5}$/.test(locationParts[0]);

        // If first part is a zip code, use the second part as the city
        const cityIndex = isZipCodeFirst ? 1 : 0;
        const city = locationParts[cityIndex] || locationParts[0]; // Fallback to first part if second doesn't exist

        let displayLocation = '';

        // Check if this is a US location
        const isUS = locationParts.some(part =>
            part === 'United States' ||
            part === 'USA' ||
            part === 'US'
        );

        if (isUS) {
            // For US locations, try to find the state
            // States can be in the format "Florida" or "FL"
            const statePattern = /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New\s+Hampshire|New\s+Jersey|New\s+Mexico|New\s+York|North\s+Carolina|North\s+Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode\s+Island|South\s+Carolina|South\s+Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West\s+Virginia|Wisconsin|Wyoming)\b/i;

            // Find the part that contains a state
            const statePart = locationParts.find(part => statePattern.test(part));

            if (statePart) {
                displayLocation = `${city}, ${statePart}`;
            } else {
                // Fallback to city and country if state not found
                displayLocation = `${city}, US`;
            }
        } else if (locationParts.length >= 2) {
            // For non-US locations, show City, Country
            const country = locationParts[locationParts.length - 1];
            displayLocation = `${city}, ${country}`;
        } else {
            // Fallback to just the city
            displayLocation = city;
        }

        return (
            <Box sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                mb: 0,
                mt: -.5,
                fontSize: '0.8rem',
                color: 'rgba(255, 255, 255, 0.8)',
                position: 'absolute',
                top: isMobile ? 2.5 : 6,
                left: 0,
                right: 0,
                zIndex: 1
            }}>
                <BsGeoAltFill style={{ marginRight: '2px', fontSize: '0.8rem' }} />
                <Typography variant='body2' sx={{ fontWeight: 'medium' }}>
                    {displayLocation}
                </Typography>
            </Box>
        );
    };

    const renderCurrentWeatherItem = () => {
        return weatherData &&
        <Box mt={locationName ? 3 : 0.5} mb={1}>
            <Box sx={styles.center}>
                <Box>{weatherDescriptions[weatherData?.current?.weathercode]?.icon}</Box>
                <Box ml={1} sx={{ fontSize: '1.4rem' }}>{convertTemperature(weatherData.current?.temperature_2m)}°{isFahrenheit ? 'F' : 'C'}</Box>
            </Box>
        </Box>;
    };

    const renderWeatherItem = () => {
        return weatherData && Array.from({ length: forecastDays }, (_, index) => {
            const weatherCode = weatherData.daily?.weathercode[index];
            const weatherInfo = weatherDescriptions[weatherCode] || { description: 'Unknown', icon: <BsCloudSunFill style={{ fontSize: '2.4rem' }} /> };
            const date = new Date(weatherData.daily?.time[index]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
            const sunrise = weatherData.daily?.sunrise[index] || 'N/A';
            const sunset = weatherData.daily?.sunset[index] || 'N/A';

            return (
                <Grid sx={{
                    ...styles.vcenter,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center', }}
                key={index}>
                    <Box sx={{ textAlign: 'center', mb: 0.5, fontSize: '1rem', lineHeight: 1 }}>{getDay(weatherData.daily?.time[index])}</Box>

                    <Tooltip
                        title={
                            <Box sx={{ p: 2 }}>
                                <Typography variant='body2' align={'center'} sx={{ fontWeight: 'bold' }}>{date}</Typography>
                                <Typography variant='body2' align={'center'} mb={2}>{weatherInfo.description}</Typography>
                                <Typography variant='body2'>
                                    <strong>High:</strong> {convertTemperature(weatherData.daily.temperature_2m_max[index])}°{isFahrenheit ? 'F' : 'C'}
                                </Typography>
                                <Typography variant='body2'>
                                    <strong>Low:</strong> {convertTemperature(weatherData.daily.temperature_2m_min[index])}°{isFahrenheit ? 'F' : 'C'}
                                </Typography>
                                <Typography variant='body2'>
                                    <strong>Wind Speed:</strong> {weatherData.current.windspeed_10m} mph
                                </Typography>
                                <Typography variant='body2'>
                                    <strong>Sunrise:</strong> {new Date(sunrise).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                </Typography>
                                <Typography variant='body2'>
                                    <strong>Sunset:</strong> {new Date(sunset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                </Typography>
                            </Box>
                        }
                        open={openTooltipIndex === index}
                        onClose={() => setOpenTooltipIndex(null)}
                        placement='bottom'
                        arrow
                        disableFocusListener
                        disableHoverListener
                        disableTouchListener
                        componentsProps={{
                            tooltip: {
                                sx: {
                                    bgcolor: COLORS.BORDER, // Solid dark background
                                    '.MuiTooltip-arrow': {
                                        color: COLORS.BORDER // Match the arrow color
                                    }
                                }
                            }
                        }}
                    >
                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            <Box
                                onClick={(e) =>{
                                    e.stopPropagation(); // Prevents tooltip from closing when clicking inside
                                    setOpenTooltipIndex(openTooltipIndex === index ? null : index);}
                                }
                                sx={{
                                    cursor: 'pointer',
                                    mt: -0.25,
                                }}
                            >
                                {weatherInfo.icon}
                            </Box>
                            <Box sx={{ fontSize: { xs: '1rem', sm: '1rem', xl: '1.25rem' }, textAlign: 'center', mt: -0.5, lineHeight: 1.1 }}>
                                {convertTemperature(weatherData.daily?.temperature_2m_max[index])}°
                                {isFahrenheit ? 'F' : 'C'}
                            </Box>
                        </Box>
                    </Tooltip>
                </Grid>
            );
        });
    };

    // If there's an error, show full-screen error message
    if (errorMessage) {
        return (
            <Box sx={{
                height: '100%',
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                p: 2
            }}>
                <Typography variant='subtitle1' align='center' sx={{ mb: 1 }}>
                    {!errorMessage || errorMessage === 'null' ? 'Error fetching weather data' : errorMessage}
                </Typography>
                <Button
                    variant='contained'
                    color='primary'
                    onClick={realtime.reconnect}
                    disabled={isLoading}
                    sx={{ mt: 2 }}
                >
                    {isLoading ? 'Retrying...' : 'Retry'}
                </Button>
            </Box>
        );
    }

    return (
        <CardContent sx={{
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            position: 'relative',
            overflow: 'hidden',
            pt: 1,
            pb: 0
        }}>
            {isLoading ? (
                // Same rows as the forecast below; the location comes from the settings, so it is already known
                <Grid sx={{ width: '100%' }} {...loadingProps}>
                    {renderLocationName()}
                    <Box mt={locationName ? 3 : 0.5} mb={1}>
                        <Box sx={styles.center}>
                            <Box><Skeleton variant='rounded' sx={iconSkeletonSx} /></Box>
                            <TextSkeleton width='3.5ch' fontSize='1.4rem' lineHeight={1.5} sx={{ ml: 1 }} />
                        </Box>
                    </Box>
                    <Grid container gap={{ xs: 3, sm: 3, md: 3.5, lg: 4.5, xl: 5.5 }} sx={{ px: 1, mt: 0, justifyContent: 'center' }}>
                        {forecastDays > 1 && Array.from({ length: forecastDays }, (_, index) => (
                            <Grid key={index} sx={{ ...styles.vcenter, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                                <TextSkeleton width='3ch' fontSize='1rem' lineHeight={1} sx={{ mb: 0.5 }} />
                                <Box sx={{ mt: -0.25 }}><Skeleton variant='rounded' sx={iconSkeletonSx} /></Box>
                                <TextSkeleton width='4ch' fontSize='1rem' lineHeight={1.1} sx={{ mt: -0.5 }} />
                            </Grid>
                        ))}
                    </Grid>
                </Grid>
            ) : weatherData ? (
                <Grid sx={{ width: '100%' }}>
                    {/* Location Name */}
                    {renderLocationName()}
                    {/* 1 Day */}
                    {renderCurrentWeatherItem()}
                    {/* 5 Day */}
                    <Grid container gap={{ xs: 3, sm: 3, md: 3.5, lg: 4.5, xl: 5.5 }} sx={{ px: 1, mt: 0, justifyContent: 'center' }}>
                        { forecastDays > 1 && renderWeatherItem() }
                    </Grid>
                </Grid>
            ) : (
                <Box
                    sx={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        textAlign: 'center',
                        padding: 2
                    }}
                >
                    <Typography variant='subtitle1'>
                        Weather unavailable
                    </Typography>
                    <Typography variant='caption' sx={{ mt: 1 }}>
                        Please set a location in the widget settings
                    </Typography>
                </Box>
            )}
        </CardContent>
    );
};
