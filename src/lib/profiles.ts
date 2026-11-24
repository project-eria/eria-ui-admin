// Terminal profiles (eria-auth termprofiles.go): the names of their formats
// and the size of the frame a fixed format is shown in on a desktop.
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

/** CSS size of the frame of a fixed format, desktop: none (it fits the window).
 * ponytail: one size per format; a profile per device model if they differ much. */
export const frameSize = (format: ProfileFormat | string): { width: number; height: number } | null =>
	(<Record<string, { width: number; height: number }>>{
		phone: { width: 390, height: 844 },
		tablet: { width: 820, height: 1180 },
		'wall-tablet': { width: 1280, height: 800 },
		tv: { width: 1920, height: 1080 }
	})[format] ?? null;
