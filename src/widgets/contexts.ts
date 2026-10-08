// Contexts of manager-contexts (states of the house: away, guests…) that people switch on and off.
import { css, html } from 'lit';
import { EriaWidget, widgetStyles } from './base';
import { m } from '../lib/paraglide/messages';

export interface Context {
	id: string;
	label: string;
}

// Set every day by manager-contexts itself: never offered to people.
const daily = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'weekday', 'weekend']);

/** One switch per context; active contexts missing from `contexts` are shown too (by id).
 * The group name is not shown: the section heading around it says "Contexts". */
export class EriaContexts extends EriaWidget {
	static properties = { ...EriaWidget.properties, contexts: { attribute: false } };
	static styles = [
		widgetStyles,
		css`
			ul {
				display: grid;
				grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
				gap: 0.5rem;
				margin: 0;
				padding: 0;
				list-style: none;
			}
		`
	];
	declare contexts: Context[];

	constructor() {
		super();
		this.contexts = [];
	}

	protected watched() {
		return ['actives'];
	}

	render() {
		const actives = Array.isArray(this.values.actives) ? (this.values.actives as string[]) : [];
		const known = new Set(this.contexts.map((context) => context.id));
		const shown = [
			...this.contexts,
			...actives.filter((id) => !known.has(id) && !daily.has(id)).map((id) => ({ id, label: id }))
		];
		return html`<div class="card" role="group" aria-labelledby="contexts-title">
			<span class="vh" id="contexts-title">${this.label}</span>
			<ul>
				${shown.map((context) => {
					const on = actives.includes(context.id);
					return html`<li>
						<button
							class="tile ${on ? 'lit' : ''}"
							role="switch"
							aria-checked=${on ? 'true' : 'false'}
							?disabled=${this.locked || this.values.actives === undefined}
							@click=${() => this.act(on ? 'unsetContext' : 'setContext', context.id)}
						>
							<span class="label">${context.label}</span>
							<span class="state" aria-hidden="true">${on ? m.context_on() : m.context_off()}</span>
						</button>
					</li>`;
				})}
			</ul>
		</div>`;
	}
}
