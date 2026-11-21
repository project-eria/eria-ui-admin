// Which widget of the Base theme renders a capability, with its variants and
// sizes. Pure data: no DOM needed.
import type { Variant } from './base';

/** Card size in grid cells: [width, height]. 1 × 1 only where the text is short (sensor values). */
export type Size = [number, number];
export type Sizes = Partial<Record<Variant, Size[]>>;

export interface CapabilityWidget {
	tag: string;
	/** Variants the widget offers, with their allowed sizes (first = default). */
	sizes: Sizes;
	confirm?: boolean;
}

const sensor: CapabilityWidget = {
	tag: 'eria-sensor',
	sizes: { value: [[2, 1], [1, 1], [2, 2]], tile: [[2, 1]], full: [[4, 2]] }
};
const shutter: CapabilityWidget = {
	tag: 'eria-shutter',
	sizes: { tile: [[2, 2]], full: [[4, 3], [2, 4]], value: [[2, 1]] }
};

/** Widgets of the Base theme, per capability. */
export const catalog: Record<string, CapabilityWidget> = {
	LightBasic: { tag: 'eria-light', sizes: { tile: [[2, 1]], value: [[2, 1]] } },
	LightDimmer: { tag: 'eria-light', sizes: { tile: [[2, 2]], full: [[4, 2]], value: [[2, 1]] } },
	ShutterBasic: shutter,
	ShutterPosition: shutter,
	GarageDoor: { tag: 'eria-garage', confirm: true, sizes: { tile: [[2, 2]], full: [[4, 2]], value: [[2, 1]] } },
	Trigger: { tag: 'eria-trigger', sizes: { tile: [[2, 1]], value: [[2, 1], [1, 1]] } },
	TemperatureSensor: sensor,
	VoltageSensor: sensor,
	HygrometerSensor: sensor,
	BarometerSensor: sensor,
	WindgaugeSensor: { ...sensor, sizes: { ...sensor.sizes, tile: [[2, 2]] } }, // two readings
	WaterMeter: sensor,
	UVSensor: sensor,
	PHSensor: sensor,
	ORPSensor: sensor,
	Contexts: { tag: 'eria-contexts', sizes: { full: [[4, 2]] } },
	Camera: { tag: 'eria-camera', sizes: { tile: [[2, 2], [4, 3]] } }
};

/** The widget of a capability; undefined for generic services. */
export function resolve(capability: string): CapabilityWidget | undefined {
	return catalog[capability];
}
