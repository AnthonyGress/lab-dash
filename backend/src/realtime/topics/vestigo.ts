import { describeUpstreamError, readConnection, sourceId } from '../../services/upstream';
import { readVestigoStats, VESTIGO_DEFAULT_PORT } from '../../services/vestigo';
import { resolveItem } from '../access';
import { Registry } from '../registry';

const VESTIGO_WIDGET_TYPES = ['vestigo-widget'];
// Vestigo reads new playtime every few minutes at most
const INTERVAL_MS = 60_000;

export const registerVestigoTopics = (registry: Registry): void => {
    // Playtime, games and the current streak of a Vestigo server
    registry.topic('vestigo.stats', (principal, itemId) => {
        const connection = readConnection(resolveItem(principal, itemId, VESTIGO_WIDGET_TYPES), VESTIGO_DEFAULT_PORT);

        return {
            key: `vestigo.stats:${sourceId(connection)}`,
            intervalMs: INTERVAL_MS,
            read: async signal => {
                try {
                    return await readVestigoStats(connection, signal);
                } catch (error) {
                    throw describeUpstreamError('Vestigo', error);
                }
            }
        };
    });
};
