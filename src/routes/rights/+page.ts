import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Rights now live in each object's sheet: old links land there.
export const load: PageLoad = ({ url }) => {
	const thing = url.searchParams.get('thing');
	redirect(307, thing ? `/things/${encodeURIComponent(thing)}?tab=rights` : '/things?filter=todo');
};
