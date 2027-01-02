import { DashboardItem, ITEM_TYPE } from '../types';
import { GroupItem } from '../types/group';

/** A shortcut on the dashboard, or one inside a group, which keeps its settings on the item itself */
type Shortcut = DashboardItem | GroupItem;

/** An edit of a shortcut: as it was, and as it is now */
export type ShortcutEdit = { before: Shortcut; after: Shortcut };

type HealthCheck = Pick<GroupItem, 'healthUrl' | 'healthCheckType' | 'notifyOnStatusChange'>;

const FIELDS = ['healthUrl', 'healthCheckType', 'notifyOnStatusChange'] as const;

/** The health check settings that are set, and only those */
const readHealthCheck = (shortcut: Shortcut): HealthCheck => {
    const source = shortcut.config ?? shortcut;
    return Object.fromEntries(FIELDS.filter(field => source[field]).map(field => [field, source[field]]));
};

const isSame = (a: HealthCheck, b: HealthCheck): boolean => FIELDS.every(field => a[field] === b[field]);

const withHealthCheck = <T extends object>(source: T, check: HealthCheck): T => {
    const rest = { ...source } as Record<string, unknown>;
    for (const field of FIELDS) delete rest[field];
    return { ...rest, ...check } as T;
};

/**
 * Gives the copies of an edited shortcut in another layout the same health check.
 * A service is checked as long as any copy asks for it, so turning the check off in
 * the desktop layout alone would not stop it. Dragging a shortcut into a group gives
 * it a new id in that layout only, so copies are also recognised by their URL.
 *
 * @returns the layout itself when the edit left the health check alone or there is nothing to change
 */
export const copyHealthCheck = (layout: DashboardItem[], { before, after }: ShortcutEdit): DashboardItem[] => {
    const check = readHealthCheck(after);
    if (isSame(readHealthCheck(before), check)) return layout;

    // '#' is what a shortcut without a URL is saved with
    const url = before.url && before.url !== '#' ? before.url : undefined;
    const needsChange = (shortcut: Shortcut): boolean =>
        (shortcut.id === before.id || (url !== undefined && shortcut.url === url)) && !isSame(readHealthCheck(shortcut), check);

    let changed = false;
    const updated = layout.map(item => {
        if (item.type === ITEM_TYPE.APP_SHORTCUT && needsChange(item)) {
            changed = true;
            return { ...item, config: withHealthCheck(item.config ?? {}, check) };
        }

        const children: GroupItem[] | undefined = item.type === ITEM_TYPE.GROUP_WIDGET ? item.config?.items : undefined;
        if (children?.some(needsChange)) {
            changed = true;
            const items = children.map(child => (needsChange(child) ? withHealthCheck(child, check) : child));
            return { ...item, config: { ...item.config, items } };
        }
        return item;
    });

    return changed ? updated : layout;
};
