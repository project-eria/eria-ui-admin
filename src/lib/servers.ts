// The servers added on this terminal (NETWORK-PLAN §3.6): their palette.
// The color only helps recognize a server; its name always goes with it.
import { m } from './paraglide/messages.js';

/** Same order as the Rust side's PALETTE: the first free one is proposed. */
export const palette = ['blue', 'orange', 'green', 'violet', 'pink', 'teal', 'amber', 'slate'] as const;

/** The color's name, read by screen readers and written next to the swatches. */
export const colorName = (color: string) => (m as unknown as Record<string, () => string>)[`color_${color}`]?.() ?? color;

/** CSS value of a server color (shades per scheme in app.css). */
export const colorVar = (color: string) => `var(--server-${color})`;

/** The name proposed for a server found on the LAN: its network, else its
 * advertised name without the "ERIA " prefix. */
export const proposedName = (found: { name: string; network?: string | null }) => found.network || found.name.replace(/^ERIA /, '');

/** The first color no saved server has yet, else the first one. */
export const freeColor = (used: string[]) => palette.find((c) => !used.includes(c)) ?? palette[0];
