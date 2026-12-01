import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { getAmdGpus } from '../../src/system-monitor/gpu';

const AMD = '0x1002';
const roots: string[] = [];

/**
 * A stand-in for /sys/class/drm: each card is a map of file paths, relative to its
 * `device` folder, to their content.
 */
const drmTree = (cards: Record<string, Record<string, string>>): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-dash-drm-'));
    roots.push(root);

    for (const [card, files] of Object.entries(cards)) {
        fs.mkdirSync(path.join(root, card, 'device'), { recursive: true });
        for (const [relative, content] of Object.entries(files)) {
            const file = path.join(root, card, 'device', relative);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            // sysfs ends every value with a newline
            fs.writeFileSync(file, `${content}\n`);
        }
    }

    return root;
};

/** What the amdgpu driver publishes for a Radeon RX 6800 */
const RX_6800 = {
    vendor: AMD,
    gpu_busy_percent: '37',
    mem_info_vram_used: '2147483648',
    mem_info_vram_total: '17163091968',
    'hwmon/hwmon3/temp1_label': 'edge',
    'hwmon/hwmon3/temp1_input': '52000',
    'hwmon/hwmon3/temp2_label': 'junction',
    'hwmon/hwmon3/temp2_input': '61500',
    'hwmon/hwmon3/temp3_label': 'mem',
    'hwmon/hwmon3/temp3_input': '58000',
    'hwmon/hwmon3/fan1_input': '1340'
};

after(() => {
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

describe('reading AMD graphics cards from sysfs', () => {
    it('reads usage, junction and VRAM temperature, fan speed and VRAM of an amdgpu card', async () => {
        const root = drmTree({ card0: RX_6800 });
        // The outputs of a card sit next to it and are not cards themselves
        fs.mkdirSync(path.join(root, 'card0-HDMI-A-1'));
        fs.mkdirSync(path.join(root, 'renderD128'));

        assert.deepEqual(await getAmdGpus(root), [{
            vendor: 'AMD',
            usage: 37,
            temperature: 61.5,
            memoryTemperature: 58,
            fanSpeed: 1340,
            vramUsed: 2147483648,
            vramTotal: 17163091968
        }]);
    });

    it('goes by sensor position on kernels that do not label the sensors', async () => {
        const root = drmTree({
            card0: {
                vendor: AMD,
                'hwmon/hwmon0/temp1_input': '40000',
                'hwmon/hwmon0/temp2_input': '70000',
                'hwmon/hwmon0/temp3_input': '66000'
            }
        });

        const [gpu] = await getAmdGpus(root);
        assert.equal(gpu.temperature, 70);
        assert.equal(gpu.memoryTemperature, 66);
    });

    it('uses the edge sensor on cards with a single sensor and leaves what is missing empty', async () => {
        const root = drmTree({
            card1: { vendor: AMD, gpu_busy_percent: '0', 'hwmon/hwmon2/temp1_label': 'edge', 'hwmon/hwmon2/temp1_input': '43000' }
        });

        assert.deepEqual(await getAmdGpus(root), [{
            vendor: 'AMD',
            usage: 0,
            temperature: 43,
            memoryTemperature: null,
            fanSpeed: null,
            vramUsed: null,
            vramTotal: null
        }]);
    });

    it('skips cards of other vendors and puts the card with the most VRAM first', async () => {
        const root = drmTree({
            // Graphics built into an AMD processor
            card0: { vendor: AMD, gpu_busy_percent: '3', mem_info_vram_total: '536870912' },
            card1: RX_6800,
            // Intel and NVIDIA
            card2: { vendor: '0x8086', gpu_busy_percent: '99' },
            card3: { vendor: '0x10de' }
        });

        const gpus = await getAmdGpus(root);
        assert.deepEqual(gpus.map(gpu => gpu.usage), [37, 3]);
    });

    it('treats a reading that is not a number as missing', async () => {
        const root = drmTree({ card0: { vendor: AMD, gpu_busy_percent: 'n/a', 'hwmon/hwmon0/fan1_input': '' } });

        const [gpu] = await getAmdGpus(root);
        assert.equal(gpu.usage, null);
        assert.equal(gpu.fanSpeed, null);
    });

    it('finds nothing where there is no graphics card or no sysfs', async () => {
        assert.deepEqual(await getAmdGpus(drmTree({})), []);
        assert.deepEqual(await getAmdGpus(path.join(os.tmpdir(), 'lab-dash-no-such-drm')), []);
    });
});
