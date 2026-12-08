// What went wrong, in words (critique F19). A failed request's type says it
// plainly; the raw message is kept only where it tells something the type
// does not (the Thing's own error, an invalid value).
import { OpError } from './client/eria.ts';
import { m } from './paraglide/messages.js';

export function detail(e: unknown): string {
	const raw = e instanceof Error ? e.message : String(e);
	// A fault of the program itself says nothing to the admin (critique F54): said
	// in words here, kept whole in the console for whoever looks into it.
	if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError) {
		console.error(e);
		return m.error_unexpected();
	}
	if (!(e instanceof OpError)) return raw;
	switch (e.type) {
		case 'offline':
			return m.error_offline();
		case 'timeout':
			return m.error_timeout();
		case 'refused':
			return m.error_refused();
		default:
			return raw;
	}
}
