// Journal of one event (lot 21): its latest occurrences, newest first, with
// their time. Kept since the widget was shown; the server keeps no history.
import { html, type PropertyValues } from 'lit';
import { EriaWidget, widgetStyles } from './base';
import { m } from '../lib/paraglide/messages';

const KEPT = 5;

export class EriaJournal extends EriaWidget {
	static properties = { ...EriaWidget.properties, event: {}, entries: { state: true } };
	static styles = widgetStyles;
	declare event?: string;
	declare entries: { at: Date; value: unknown }[];

	#stop?: () => void;

	constructor() {
		super();
		this.entries = [];
	}

	protected updated(changed: PropertyValues<this>) {
		super.updated(changed);
		if (changed.has('thing') || changed.has('event')) this.#listen();
	}

	connectedCallback() {
		super.connectedCallback();
		if (this.hasUpdated) this.#listen();
	}

	disconnectedCallback() {
		super.disconnectedCallback();
		this.#stop?.();
		this.#stop = undefined;
	}

	#listen() {
		this.#stop?.();
		if (!this.thing || !this.event) return;
		this.#stop = this.thing.subscribe(this.event, (value) => {
			this.entries = [{ at: new Date(), value }, ...this.entries].slice(0, KEPT);
		});
	}

	render() {
		const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
		const shown = (v: unknown) => (v === null || v === undefined || v === '' ? '' : ` · ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
		return html`<div class="card">
			<span class="label">${this.label}</span>
			${this.entries.length === 0
				? html`<span class="muted">${m.journal_empty()}</span>`
				: html`<ol class="journal">
						${this.entries.map((e) => html`<li><time datetime=${e.at.toISOString()}>${time.format(e.at)}</time><span class="value">${shown(e.value)}</span></li>`)}
					</ol>`}
		</div>`;
	}
}
