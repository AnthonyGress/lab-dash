import { useLiveData } from './useLiveData';
import { ServiceStatus, ServiceStatusName } from '../types/uptime';

/**
 * State of a dashboard item's service: online, pending (not answering, being checked again),
 * offline, or null while unknown. The server checks the target saved on the item, so only the item ID is sent.
 */
export function useServiceStatus(itemId: string | null | undefined): ServiceStatusName | null {
    const { data } = useLiveData<ServiceStatus>('service.health', itemId ?? undefined, Boolean(itemId));

    // An unreachable service arrives as "offline" data; an error only means the item cannot be checked (yet)
    return data?.status ?? null;
}
