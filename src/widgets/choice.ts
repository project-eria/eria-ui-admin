// Choice among given values: one (`enum`) or several at once (array of `enum`).
import { css, html } from 'lit';
import { EriaWidget, widgetStyles } from './base';
import { same, toggle, type Choice } from './choices';
import { m } from '../lib/paraglide/messages';

/** Toggle buttons in a group: one pressed (single choice) or any number (multiple). Sent at once. */
export class EriaChoice extends EriaWidget {
	static properties = { ...EriaWidget.properties, choices: { attribute: false }, multiple: { type: Boolean } };
	static styles = [
		widgetStyles,
		css`
			ul {
				display: grid;
				grid-template-columns: repeat(auto-fill, minmax(min(100%, 8rem), 1fr));
				gap: 0.5rem;
				margin: 0.5rem 0 0;
				padding: 0;
				list-style: none;
			}
		`
	];
	declare choices: Choice[];
	declare multiple: boolean;

	constructor() {
		super();
		this.choices = [];
		this.multiple = false;
	}

	#chosen(value: unknown): unknown[] {
		if (this.multiple) return Array.isArray(value) ? value : [];
		return value === undefined ? [] : [value];
	}

	#pick(choice: Choice, on: boolean) {
		const current = this.#chosen(this.values[this.property!]);
		const next = this.multiple ? toggle(current, choice.value, on) : choice.value;
		this.run(() => this.thing!.write(this.property!, next));
	}

	render() {
		const value = this.values[this.property!];
		const chosen = this.#chosen(value);
		return html`<div class="card" role="group" aria-labelledby="choice-title">
			<span class="label" id="choice-title">${this.label}</span>
			<ul>
				${this.choices.map((c) => {
					const on = chosen.some((v) => same(v, c.value));
					return html`<li>
						<button
							class="tile ${on ? 'lit' : ''}"
							aria-pressed=${on ? 'true' : 'false'}
							?disabled=${this.locked || value === undefined}
							@click=${() => this.#pick(c, on)}
						>
							<span class="label">${c.label}</span>
							<span class="state" aria-hidden="true">${on ? m.choice_on() : ''}</span>
						</button>
					</li>`;
				})}
			</ul>
		</div>`;
	}
}
