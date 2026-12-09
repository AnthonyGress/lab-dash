import { ITEM_TYPE } from '../types';

export const initialItems = [
    { id: 'weather-widget', label: 'Weather Widget', type: ITEM_TYPE.WEATHER_WIDGET },
    { id: 'time-date-widget', label: 'Time & Date Widget', type: ITEM_TYPE.DATE_TIME_WIDGET },
    { id: 'system-monitor-widget', label: 'System Monitor Widget', type: ITEM_TYPE.SYSTEM_MONITOR_WIDGET },
];

// In development the backend runs on its own port: `npm run dev` at the repository root passes
// the one it picked as VITE_BACKEND_PORT, and 2023 is where the backend starts on its own
export const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || (
    import.meta.env.PROD
        ? ''
        : `http://${window.location.hostname}:${import.meta.env.VITE_BACKEND_PORT || 2023}`
);

export const FIFTEEN_MIN_IN_MS = 900000;
export const TWO_MIN_IN_MS = 120000;
export const THIRTY_SEC_IN_MS = 30000;
export const TWENTY_SEC_IN_MS = 20000;

export const BUG_REPORT_URL = 'https://github.com/AnthonyGress/lab-dash/issues/new?template=bug_report.md';
