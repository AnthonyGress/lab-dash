import { Request, Response, Router } from 'express';
import { StatusCodes } from 'http-status-codes';

import { authenticateToken } from '../middleware/auth.middleware';
import {
    getPublicKey,
    PushInputError,
    removeSubscription,
    saveSubscription,
    sendTestNotification
} from '../services/push';

export const pushRoute = Router();

// Notifications tell an account about its dashboard: every route needs a login
pushRoute.use(authenticateToken);

/** The host name the caller has the dashboard open on. */
const dashboardHost = (req: Request): string | undefined => {
    // The browser states the page's own address; behind a proxy the request itself may name an internal host
    try {
        if (req.headers.origin) return new URL(req.headers.origin).hostname;
    } catch {
        // Not a URL: the request's host it is
    }
    return req.hostname;
};

const fail = (res: Response, error: unknown, fallback: string): void => {
    if (error instanceof PushInputError) {
        res.status(StatusCodes.BAD_REQUEST).json({ message: error.message });
        return;
    }
    console.error(`${fallback}:`, (error as Error)?.message ?? error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: fallback });
};

// GET - The key a browser needs to subscribe to this server's notifications
pushRoute.get('/key', async (_req: Request, res: Response): Promise<void> => {
    try {
        res.json({ publicKey: await getPublicKey() });
    } catch (error) {
        fail(res, error, 'Notifications are not available');
    }
});

// POST - Subscribe this device, with the body `PushSubscription.toJSON()` gives
pushRoute.post('/subscriptions', (req: Request, res: Response): void => {
    try {
        saveSubscription(req.user!.username, req.body, dashboardHost(req));
        res.status(StatusCodes.CREATED).json({ message: 'Subscribed' });
    } catch (error) {
        fail(res, error, 'Could not save the subscription');
    }
});

// DELETE - Stop notifying a device of the caller
pushRoute.delete('/subscriptions', (req: Request, res: Response): void => {
    try {
        removeSubscription(req.user!.username, req.body?.endpoint);
        res.json({ message: 'Unsubscribed' });
    } catch (error) {
        fail(res, error, 'Could not remove the subscription');
    }
});

// POST - Send a notification to a device of the caller, to show that it arrives
pushRoute.post('/test', async (req: Request, res: Response): Promise<void> => {
    try {
        if (await sendTestNotification(req.user!.username, req.body?.endpoint)) {
            res.json({ message: 'Sent' });
            return;
        }
        res.status(StatusCodes.BAD_GATEWAY).json({ message: 'The push service did not accept the notification' });
    } catch (error) {
        fail(res, error, 'Could not send the notification');
    }
});
