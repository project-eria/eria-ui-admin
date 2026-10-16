// Minimal theme: a technical example of the theme contract (PLAN §5.00),
// not a design. One page type that lists the elements with the widgets the
// app picked from theme.json; two widgets borrowed from Base through the SDK.
import { LitElement, html, css, nothing, EriaLight, EriaValue, widget, messages as m } from '/_sdk/eria-widgets.js';

class MinimalPage extends LitElement {
	static properties = {
		page: { attribute: false },
		elements: { attribute: false },
		options: { attribute: false },
		session: { attribute: false },
		pages: { attribute: false }
	};
	static styles = css`
		:host {
			display: block;
			min-block-size: 100vh;
			padding: 1rem;
			background: var(--minimal-bg, Canvas);
			color: var(--minimal-ink, CanvasText);
			font-family: Georgia, serif;
		}
		nav ul {
			display: flex;
			flex-wrap: wrap;
			gap: 0.5rem;
			padding: 0;
			list-style: none;
		}
		button {
			min-block-size: 2.75rem;
			padding-inline: 0.75rem;
			font: inherit;
		}
		button[aria-current='page'] {
			font-weight: 700;
			text-decoration: underline;
		}
		ul.elements {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
			gap: 0.75rem;
			padding: 0;
			list-style: none;
		}
		.warning {
			color: var(--minimal-accent, CanvasText);
		}
	`;

	#send(name, detail) {
		this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
	}

	render() {
		const page = this.page;
		return html`
			<nav aria-label="Pages">
				<ul>
					${(this.pages ?? []).map(
						(p) =>
							html`<li><button aria-current=${p.id === page.id ? 'page' : nothing} @click=${() => this.#send('eria-navigate', { page: p.id })}>${p.title}</button></li>`
					)}
					${this.session?.signedIn ? nothing : html`<li><button @click=${() => this.#send('eria-signin')}>${m.sign_in()}</button></li>`}
				</ul>
			</nav>
			<h1>${page.title}</h1>
			${this.options?.subtitle ? html`<p>${this.options.subtitle}</p>` : nothing}
			<ul class="elements">
				${(this.elements ?? []).map((e) => html`<li>${widget(e) ?? html`<p class="warning">${e.name} : ${e.reason}</p>`}</li>`)}
			</ul>
		`;
	}
}

class MinimalLight extends EriaLight {}
class MinimalValue extends EriaValue {}

for (const [tag, element] of [
	['minimal-page', MinimalPage],
	['minimal-light', MinimalLight],
	['minimal-value', MinimalValue]
]) {
	if (!customElements.get(tag)) customElements.define(tag, element);
}
