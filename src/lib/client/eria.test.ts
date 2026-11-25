import { expect, test } from 'vitest';
import { EriaClient, OpError, type Transport } from './eria';

// Stand-in for the Rust side: records requests, answers them, emits events.
function fakeRust(answer: (req: { op: string }) => unknown = () => ({ result: true })) {
	const requests: Record<string, unknown>[] = [];
	const handlers = new Map<string, (payload: never) => void>();
	let connected = false;
	const transport: Transport = {
		async call<T>(command: string, args?: Record<string, unknown>) {
			if (command === 'request') {
				const req = args!.req as { op: string };
				requests.push(req);
				return answer(req) as T;
			}
			if (command === 'connected') return connected as T;
			if (command === 'cached') return { services: null, resources: null, profile: null } as T;
			return null as T;
		},
		on(event, handler) {
			handlers.set(event, handler as (payload: never) => void);
		}
	};
	const emit = (event: string, payload: unknown) => handlers.get(event)?.(payload as never);
	return { transport, requests, emit, setConnected: (c: boolean) => (connected = c) };
}

test('observations are shared, cached and sent again at each connection', async () => {
	const rust = fakeRust();
	const client = new EriaClient(rust.transport);
	await client.start();

	const a: unknown[] = [];
	const b: unknown[] = [];
	const stopA = client.observe('urn:l', 'on', (v) => a.push(v));
	const stopB = client.observe('urn:l', 'on', (v) => b.push(v));
	expect(rust.requests).toEqual([{ op: 'observe', thing: 'urn:l', name: 'on' }]); // once for 2 widgets

	rust.emit('eria://push', { push: 'value', thing: 'urn:l', property: 'on', value: true });
	const late: unknown[] = [];
	const stopLate = client.observe('urn:l', 'on', (v) => late.push(v));
	expect([a, b, late]).toEqual([[true], [true], [true]]); // late widget gets the cached value

	stopA();
	stopLate();
	expect(rust.requests).toHaveLength(1); // B still watches
	stopB();
	expect(rust.requests.at(-1)).toEqual({ op: 'unobserve', thing: 'urn:l', name: 'on' });

	// Reconnected: what is still watched is observed again.
	client.observe('urn:t', 'temp', () => {});
	rust.requests.length = 0;
	rust.emit('eria://connection', true);
	expect(rust.requests).toEqual([{ op: 'observe', thing: 'urn:t', name: 'temp' }]);
});

test('set points: pushed by the server, cleared by it or when the connection drops', async () => {
	const rust = fakeRust();
	const client = new EriaClient(rust.transport);
	await client.start();
	const seen: unknown[] = [];
	const lamp = client.thing('urn:l');
	lamp.observe('brightness', () => {});
	lamp.observeSetpoint!('brightness', (v) => seen.push(v));

	rust.emit('eria://push', { push: 'setpoint', thing: 'urn:l', property: 'brightness', value: 70 });
	const late: unknown[] = [];
	lamp.observeSetpoint!('brightness', (v) => late.push(v));
	rust.emit('eria://push', { push: 'setpoint', thing: 'urn:l', property: 'brightness' }); // reached
	rust.emit('eria://push', { push: 'setpoint', thing: 'urn:l', property: 'brightness', value: 20 });
	rust.emit('eria://connection', false);
	expect(seen).toEqual([undefined, 70, undefined, 20, undefined]);
	expect(late).toEqual([70, undefined, 20, undefined]); // a late widget gets the current one
});

test('commands go through the channel; errors keep their type', async () => {
	const rust = fakeRust((req) =>
		req.op === 'write' ? { error: { type: 'refused', message: 'read-only property' } } : { result: '2026-10-05T19:26:45+02:00' }
	);
	const client = new EriaClient(rust.transport);
	expect(client.thing('urn:a')).toBe(client.thing('urn:a'));

	await client.thing('urn:eria:service:astral:1').read('today/sunset');
	expect(rust.requests.at(-1)).toEqual({ op: 'read', thing: 'urn:eria:service:astral:1', name: 'today/sunset' });

	const err = await client.thing('urn:a').write('liters', 3).catch((e) => e);
	expect(err).toBeInstanceOf(OpError);
	expect(err).toMatchObject({ type: 'refused', message: 'read-only property' });
});

test('the profile follows sign-in and sign-out, told by the Rust side', async () => {
	const rust = fakeRust();
	const calls: [string, unknown][] = [];
	const transport: Transport = {
		...rust.transport,
		async call<T>(command: string, args?: Record<string, unknown>) {
			calls.push([command, args]);
			if (command === 'login') {
				if (args!.pin !== '4827') throw { type: 'refused', message: 'wrong PIN', retryAfter: 60 };
				rust.emit('eria://profile', { id: 2, name: 'Marlène', level: 1 });
				return { id: 2, name: 'Marlène' } as T;
			}
			if (command === 'logout') rust.emit('eria://profile', null);
			return rust.transport.call<T>(command, args);
		}
	};
	const client = new EriaClient(transport);
	const seen: unknown[] = [];
	client.onProfile = (p) => seen.push(p?.name ?? null);
	await client.start();

	rust.emit('eria://push', { push: 'welcome', profile: null, terminal: { id: 't', name: 'Salon', screen: 'tablet' } });
	const err = await client.login(2, '0000').catch((e) => e);
	expect(err).toBeInstanceOf(OpError);
	expect(err).toMatchObject({ type: 'refused', retryAfter: 60 }); // the terminal waits
	await client.login(2, '4827');
	await client.logout();
	expect(seen).toEqual([null, 'Marlène', null]);
	expect(calls.find(([c]) => c === 'login')).toEqual(['login', { profile: 2, pin: '0000' }]);
	expect(rust.requests).toEqual([]); // never through the relay's channel
});

test('start returns the local copy and the connection state', async () => {
	const rust = fakeRust();
	rust.setConnected(true);
	const client = new EriaClient(rust.transport);
	const states: boolean[] = [];
	client.onConnection = (c) => states.push(c);
	const { connected } = await client.start();
	expect(connected).toBe(true);
	expect(states).toEqual([true]);
});
