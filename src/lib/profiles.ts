// Terminal profiles (eria-auth termprofiles.go): the names of their formats.
import type { ProfileFormat } from './client/eria';
import { m } from './paraglide/messages.js';

export const formatName = (format: ProfileFormat | string): string =>
	(<Record<string, () => string>>{
		desktop: m.format_desktop,
		phone: m.format_phone,
		tablet: m.format_tablet,
		'wall-tablet': m.format_wall_tablet,
		tv: m.format_tv
	})[format]?.() ?? format;

/** A sentence telling what each format is for (the new profile form). */
export const formatHelp = (format: ProfileFormat): string =>
	({
		desktop: m.format_desktop_help,
		phone: m.format_phone_help,
		tablet: m.format_tablet_help,
		'wall-tablet': m.format_wall_tablet_help,
		tv: m.format_tv_help
	})[format]();
