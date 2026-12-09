import fs from 'fs/promises';
import path from 'path';

export type GpuInfo = {
    vendor: 'AMD';
    /** Usage in percent */
    usage: number | null;
    /** Hottest point of the chip (junction) in °C, or the edge sensor on cards that have no other */
    temperature: number | null;
    /** VRAM temperature in °C */
    memoryTemperature: number | null;
    /** Fan speed in RPM */
    fanSpeed: number | null;
    /** VRAM in bytes */
    vramUsed: number | null;
    vramTotal: number | null;
};

const DRM_ROOT = '/sys/class/drm';
const AMD_VENDOR_ID = '0x1002';
// What amdgpu calls its sensors, for kernels that do not label them
const DEFAULT_TEMPERATURE_LABELS = ['edge', 'junction', 'mem'];

const readText = async (file: string): Promise<string | null> => {
    try {
        return (await fs.readFile(file, 'utf-8')).trim();
    } catch {
        // Missing on this card, or the card is asleep and the driver refuses the read
        return null;
    }
};

const readNumber = async (file: string): Promise<number | null> => {
    const text = await readText(file);
    if (!text) return null;

    const value = Number(text);
    return Number.isFinite(value) ? value : null;
};

const findEntries = async (directory: string, pattern: RegExp): Promise<string[]> => {
    try {
        return (await fs.readdir(directory)).filter(name => pattern.test(name));
    } catch {
        return [];
    }
};

/** Sensor readings in °C by label: edge, junction, mem */
const readTemperatures = async (hwmon: string): Promise<Record<string, number>> => {
    const temperatures: Record<string, number> = {};

    await Promise.all(DEFAULT_TEMPERATURE_LABELS.map(async (defaultLabel, index) => {
        const sensor = path.join(hwmon, `temp${index + 1}`);
        const [label, millidegrees] = await Promise.all([readText(`${sensor}_label`), readNumber(`${sensor}_input`)]);
        if (millidegrees !== null) temperatures[label || defaultLabel] = millidegrees / 1000;
    }));

    return temperatures;
};

const readCard = async (device: string): Promise<GpuInfo | null> => {
    if ((await readText(path.join(device, 'vendor')))?.toLowerCase() !== AMD_VENDOR_ID) return null;

    const [hwmonName] = await findEntries(path.join(device, 'hwmon'), /^hwmon\d+$/);
    const hwmon = hwmonName ? path.join(device, 'hwmon', hwmonName) : null;
    const [usage, vramUsed, vramTotal, temperatures, fanSpeed] = await Promise.all([
        readNumber(path.join(device, 'gpu_busy_percent')),
        readNumber(path.join(device, 'mem_info_vram_used')),
        readNumber(path.join(device, 'mem_info_vram_total')),
        hwmon ? readTemperatures(hwmon) : {} as Record<string, number>,
        hwmon ? readNumber(path.join(hwmon, 'fan1_input')) : null
    ]);

    return {
        vendor: 'AMD',
        usage,
        temperature: temperatures.junction ?? temperatures.edge ?? null,
        memoryTemperature: temperatures.mem ?? null,
        fanSpeed,
        vramUsed,
        vramTotal
    };
};

/**
 * AMD graphics cards, read from what the amdgpu driver publishes in sysfs. The card
 * with the most VRAM comes first, so a dedicated card is preferred over the graphics
 * built into the processor. Empty where there is no such card, or no sysfs at all.
 */
export const getAmdGpus = async (drmRoot = DRM_ROOT): Promise<GpuInfo[]> => {
    // card0, card1... The card0-HDMI-A-1 style entries are the outputs of a card
    const cards = await findEntries(drmRoot, /^card\d+$/);
    const gpus = await Promise.all(cards.sort().map(card => readCard(path.join(drmRoot, card, 'device'))));

    return gpus
        .filter((gpu): gpu is GpuInfo => gpu !== null)
        .sort((a, b) => (b.vramTotal ?? 0) - (a.vramTotal ?? 0));
};
