import Swal from 'sweetalert2';
import { afterEach, describe, expect, it } from 'vitest';

import { PopupManager } from '../../src/components/modals/PopupManager';

const MARKUP = 'Remove "<b>bold</b><img src=x onerror=alert(1)>"?';
const noop = () => undefined;

const popup = (): HTMLElement => document.querySelector<HTMLElement>('.swal2-popup')!;

afterEach(() => {
    Swal.close();
    document.querySelectorAll('.swal2-container').forEach((node) => node.remove());
});

describe('PopupManager', () => {
    // Titles and texts carry names of downloads, media and pages, which others choose
    const dialogs: Array<[string, () => void]> = [
        ['confirmation', () => PopupManager.confirmation({ title: MARKUP, text: MARKUP, confirmAction: noop })],
        ['deleteConfirmation', () => PopupManager.deleteConfirmation({ title: MARKUP, text: MARKUP, confirmAction: noop })],
        ['threeButtonDialog', () => PopupManager.threeButtonDialog({ title: MARKUP, text: MARKUP, confirmAction: noop, denyAction: noop })]
    ];

    for (const [name, open] of dialogs) {
        it(`shows markup in the title and text of ${name} as plain text`, () => {
            open();

            for (const part of ['.swal2-title', '.swal2-html-container']) {
                const element = popup().querySelector(part)!;
                expect(element.textContent).toBe(MARKUP);
                expect(element.children).toHaveLength(0);
            }
        });
    }

    for (const [name, open] of [['success', PopupManager.success], ['failure', PopupManager.failure]] as const) {
        it(`shows markup in a ${name} message as plain text`, () => {
            open(MARKUP);

            const element = popup().querySelector('.swal2-html-container')!;
            expect(element.textContent).toBe(MARKUP);
            expect(element.children).toHaveLength(0);
        });
    }
});
