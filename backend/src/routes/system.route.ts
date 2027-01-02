import { exec } from 'child_process';
import { NextFunction, Request, Response, Router } from 'express';
import fs from 'fs';
import StatusCodes from 'http-status-codes';
import multer, { StorageEngine } from 'multer';
import { promisify } from 'util';
import wol from 'wol';

import { UPLOAD_DIRECTORY } from '../constants/constants';
import { authenticateToken, getOptionalUser, requireAdmin } from '../middleware/auth.middleware';
import { getSystemInfo } from '../system-monitor';
import { CustomError } from '../types/custom-error';
import { isPublicWakeTarget } from '../utils/config-lookup';
import { removeExistingFiles } from '../utils/utils';

export const systemRoute: Router = Router();

// Ensure the upload directory exists
if (!fs.existsSync(UPLOAD_DIRECTORY)) {
    fs.mkdirSync(UPLOAD_DIRECTORY, { recursive: true });
}

// Configure Multer storage for file uploads
const storage: StorageEngine = multer.diskStorage({
    destination: (_req, _file, cb) => {
        cb(null, UPLOAD_DIRECTORY);
    },
    filename: (_req, file, cb) => {
        cb(null, file.originalname.trim().replaceAll(' ', '_'));
    },
});

const upload: multer.Multer = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // Limit file size to 5MB
    fileFilter: (_req, file, cb) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/jpg', 'image/webp'];
        // console.log(file);

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new CustomError('Invalid file type. Only JPEG, PNG, and GIF are allowed.', StatusCodes.BAD_REQUEST));
        }
    },
});

const execAsync = promisify(exec);

// Describes the whole host, and only the widget forms use it. Widgets get their data over the
// WebSocket, which checks that the caller can see the widget.
systemRoute.get('/', [authenticateToken, requireAdmin], async (req: Request, res: Response) => {
    try {
        const networkInterface = req.query.networkInterface as string | undefined;
        const response = await getSystemInfo(networkInterface);
        if (response) {
            res.json(response);
        } else {
            res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error fetching system info' });
        }
    } catch (error) {
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Unexpected error', error });
    }
});

systemRoute.post('/upload', [authenticateToken, requireAdmin], upload.single('file'), (req: Request, res: Response, next: NextFunction) => {
    if (!req.file) {
        res.status(StatusCodes.BAD_REQUEST).json({ message: 'No file uploaded' });
        return;
    }

    try {
        // Remove all existing files except the current uploaded file
        removeExistingFiles(req.file?.filename);

        res.status(StatusCodes.OK).json({
            message: 'File uploaded successfully',
            filePath: req.file?.originalname.trim().replaceAll(' ', '_'),
        });
    } catch (error) {
        // If there's an error after file upload, delete the uploaded file
        if (req.file) {
            try {
                fs.unlinkSync(req.file.path);
            } catch (unlinkError) {
                console.error('Error removing uploaded file:', unlinkError);
            }
        }

        next(error);
    }
});

// Clean up background images (removes all files at root level in uploads directory)
systemRoute.post('/clean-background', [authenticateToken, requireAdmin], (req: Request, res: Response) => {
    try {
        // Remove all files in the root of uploads directory
        removeExistingFiles();

        res.status(StatusCodes.OK).json({
            message: 'Background images cleaned successfully'
        });
    } catch (error) {
        console.error('Error cleaning background images:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error cleaning background images',
            error: (error as Error).message
        });
    }
});

// Update container by pulling latest image and restarting
systemRoute.post('/update-container', [authenticateToken, requireAdmin], async (req: Request, res: Response) => {
    try {
        // Execute Docker commands
        await execAsync('docker pull ghcr.io/anthonygress/lab-dash:latest');

        // Get the current container ID
        const { stdout: containerId } = await execAsync('cat /proc/self/cgroup | grep docker | head -n 1 | sed "s/.*\\///" | cut -c 1-12');

        // Restart the container
        await execAsync(`docker restart ${containerId.trim()}`);

        res.status(StatusCodes.OK).json({ message: 'Update initiated. Container will restart shortly.' });
    } catch (error) {
        console.error('Error updating container:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: JSON.stringify(error),
            error: (error as Error).message
        });
    }
});

// Wake on LAN endpoint
systemRoute.post('/wol', (req: Request, res: Response) => {
    const handleWol = async () => {
        try {
            const { mac, ip, port } = req.body;

            if (!mac) {
                res.status(StatusCodes.BAD_REQUEST).json({
                    message: 'MAC address is required'
                });
                return;
            }

            // Validate MAC address format
            const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
            if (!macRegex.test(mac)) {
                res.status(StatusCodes.BAD_REQUEST).json({
                    message: 'Invalid MAC address format. Expected format: xx:xx:xx:xx:xx:xx or xx-xx-xx-xx-xx-xx'
                });
                return;
            }

            // Guests may only wake a device that a publicly visible shortcut is configured for
            if (getOptionalUser(req)?.role !== 'admin' && !isPublicWakeTarget(mac)) {
                res.status(StatusCodes.UNAUTHORIZED).json({
                    message: 'Authentication required'
                });
                return;
            }

            // Set default options
            const options: { address?: string; port?: number } = {};

            // Add optional parameters if provided and validate IP if present
            if (ip) {
                // Validate IP address format if provided
                const ipRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
                if (!ipRegex.test(ip)) {
                    res.status(StatusCodes.BAD_REQUEST).json({
                        message: 'Invalid IP address format. Expected format: xxx.xxx.xxx.xxx'
                    });
                    return;
                }
                options.address = ip;
            }

            if (port !== undefined && port !== null && port !== '') {
                // A port is a whole number from 1 to 65535; 0 and '9abc' are refused rather than guessed at
                const portNum = Number(port);
                if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
                    res.status(StatusCodes.BAD_REQUEST).json({
                        message: 'Invalid port. Port must be a number between 1 and 65535'
                    });
                    return;
                }
                options.port = portNum;
            }

            // Send the WOL packet
            await new Promise<void>((resolve, reject) => {
                try {
                    wol.wake(mac, options, (err: Error | null) => {
                        if (err) {
                            reject(err);
                        } else {
                            resolve();
                        }
                    });
                } catch (error) {
                    reject(error);
                }
            });
            console.log(`Wake-on-LAN packet sent to ${mac}`);
            res.status(StatusCodes.OK).json({
                message: 'Wake-on-LAN packet sent'
            });
        } catch (error) {
            console.error('Error sending Wake-on-LAN packet:', error);
            res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
                message: 'Error sending Wake-on-LAN packet',
                error: (error as Error).message
            });
        }
    };

    // Execute the async function with proper error handling
    handleWol().catch(error => {
        console.error('Unhandled error in WOL endpoint:', error);
        if (!res.headersSent) {
            res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
                message: 'Internal server error during Wake-on-LAN',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    });
});
