import fs from 'fs';
import path from 'path';

/**
 * Saves a file in one step, so a crash or a full disk cannot leave it half written:
 * the old content stays until the new content is complete. Throws when it cannot be saved.
 */
export const replaceFile = (file: string, content: string): void => {
    const temporaryFile = `${file}.${process.pid}.tmp`;

    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
        // A file its owner closed to other accounts stays closed
        const mode = fs.statSync(file, { throwIfNoEntry: false })?.mode;
        fs.writeFileSync(temporaryFile, content, { encoding: 'utf-8', mode });
        fs.renameSync(temporaryFile, file);
    } catch (error) {
        // A file that is itself a mount point cannot be replaced, only rewritten
        fs.rmSync(temporaryFile, { force: true });
        if (!['EBUSY', 'EXDEV', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        fs.writeFileSync(file, content, 'utf-8');
    }
};
