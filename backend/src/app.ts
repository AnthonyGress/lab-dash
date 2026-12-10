import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Application } from 'express';
import path from 'path';

import { UPLOAD_DIRECTORY } from './constants/constants';
import { errorHandler } from './middleware/error-handler';
import { generalLimiter } from './middleware/rate-limiter';
import routes from './routes';
import { isAllowedOrigin, rejectCrossSiteWrites } from './utils/origin';
import { trackRequestOrigin } from './utils/request-origin';

/**
 * Builds the Express app without starting it.
 * @param rootDir Directory that holds `public/` and `node_modules/` (the entry file's directory)
 */
export const createApp = (rootDir: string): Application => {
    const app: Application = express();

    const iconsPath = path.join(rootDir, './node_modules/@loganmarchione/homelab-svg-assets/assets');
    const iconListPath = path.join(rootDir, './node_modules/@loganmarchione/homelab-svg-assets/icons.json');

    // allow running the server behind a proxy
    app.set('trust proxy', 1);

    // Middleware
    // Pages on another origin may only read the API with the visitor's login when they are the
    // dashboard's own: the dev frontend on its own port, or an origin named in ALLOWED_ORIGINS
    app.use(cors((req, callback) => callback(null, {
        origin: isAllowedOrigin(req),
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id']
    })));
    // The frontend bundle and the config JSON shrink to about a third on the wire
    app.use(compression());

    // Static files are served before the rate limiter: one dashboard load fetches many icons and
    // bundle files, and they must not spend the allowance that keeps the page and API reachable.
    // A path with no file behind it falls through and is still counted below.
    app.use('/icon-list', express.static(iconListPath));
    // The icon set only changes when the app is upgraded
    app.use('/icons', express.static(iconsPath, { maxAge: '1d' }));
    app.use('/uploads', express.static(UPLOAD_DIRECTORY));
    app.use(express.static(path.join(rootDir, 'public'), {
        setHeaders: (res, filePath) => {
            // The build names these files after their content, so a given URL never changes
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
            // A browser must always find the current service worker, or it keeps running an old one
            if (path.basename(filePath) === 'sw.js') {
                res.setHeader('Cache-Control', 'no-cache');
            }
        }
    }));

    app.use(cookieParser());
    // Config saves and imports carry the whole dashboard, far past the 100kb default
    app.use('/api/config', express.json({ limit: '10mb' }));
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true }));

    // Everything past the static files counts against the general limit
    app.use(generalLimiter);

    app.use('/api', rejectCrossSiteWrites, trackRequestOrigin, routes);
    app.get('*', (req, res) => {
        res.sendFile(path.join(rootDir, 'public', 'index.html'));
    });

    // Global Error Handler
    app.use(errorHandler);

    return app;
};
