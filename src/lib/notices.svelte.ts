// Notifications (messages written by the admin, events of the house, state
// of ERIA), from service-notices through eria-ui-server, which already keeps
// only those the person on the terminal may see. A theme page gets them
// through its `notices` property (THEMES.md), Base through its own button and
// panel (Notices.svelte).
import type { Notice } from '../sdk';
import { client, OpError } from './client/eria';

export type { Notice };

export const notices = $state({ list: [] as Notice[] });

/** Newest first. */
export const visibleNotices = (): Notice[] => notices.list;

export const unreadCount = () => notices.list.filter((n) => !n.read).length;

/** Asks the server again (connection, sign-in, push notices-changed). */
export async function loadNotices() {
	try {
		notices.list = await client.notices();
	} catch (e) {
		// Offline: keep the last known list.
		if (!(e instanceof OpError && e.type === 'offline')) console.warn('[notices]', e);
	}
}
client.onNoticesChanged = loadNotices;

/** Marks notices as read for the signed-in person (at once here, then on the server). */
export function markRead(ids: string[]) {
	if (!ids.length) return;
	notices.list = notices.list.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n));
	client.markRead(ids).catch((e: OpError) => {
		if (e.type !== 'offline') console.warn('[notices] markRead', e.message);
	});
}
