// The state of the moment of the devices an « Ajouter » window lists: their
// state properties are followed while the window is open, then let go.
import { client, type Service } from '../client/eria';
import { isActive, stateProperties, stateText } from './addable';

export function followStates(services: Service[]) {
	const values = $state<Record<string, Record<string, unknown>>>({});
	const stops = services.flatMap((s) =>
		stateProperties(s).map((p) =>
			client.observe(s.thing, p, (v) => {
				values[s.id] = { ...values[s.id], [p]: v };
			})
		)
	);
	return {
		/** « Allumée à 60 % », « Hors ligne »… ('' while unknown). */
		text: (s: Service) => stateText(s, values[s.id] ?? {}),
		active: (s: Service) => isActive(s, values[s.id] ?? {}),
		stop: () => stops.forEach((stop) => stop())
	};
}
