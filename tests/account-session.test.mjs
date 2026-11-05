import assert from "node:assert/strict";
import test from "node:test";
import { AuthRetryableFetchError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { loadModule } from "./helpers/load-module.mjs";

const context = (search = "") => ({ cookies: {}, url: new URL(`https://ibuycarkeys.com/api/account-session.json${search}`) });
const loadEndpoint = async ({ user = null, profile = null, fails = false } = {}) => {
	const profileReads = [];
	const { GET } = await loadModule("src/pages/api/account-session.json.ts", { mocks: {
		"~/lib/accountAuth": {
			getAccountUser: async () => {
				if (fails) throw new Error("Private credentials and internal service details");
				return user;
			},
			getAccountProfile: async (id) => { profileReads.push(id); return profile; },
		},
		"~/lib/actionFeedback": { consumeActionFeedback: () => "You're signed in." },
	} });
	return { GET, profileReads };
};

test("anonymous navigation does not initialize Supabase or require its credentials", async () => {
	const { getAccountUser } = await loadModule("src/lib/accountAuth.ts", { mocks: {
		"@supabase/supabase-js": { createClient: () => { throw new Error("Guests must not initialize auth"); } },
		"~/lib/supabaseAdmin": { getSupabaseAdmin: () => { throw new Error("Unexpected database access"); } },
	} });
	assert.equal(await getAccountUser({ get: () => undefined }), null);
});

const loadAuth = async ({ verification, refresh }) => {
	const values = new Map([
		["ibuycarkeys_access_token", "expired-access"],
		["ibuycarkeys_refresh_token", "valid-refresh"],
	]);
	const updates = [];
	const calls = [];
	const { getAccountUser } = await loadModule("src/lib/accountAuth.ts", { mocks: {
		"@supabase/supabase-js": { isAuthRetryableFetchError, createClient: () => ({ auth: {
			getUser: async (token) => { calls.push(["verify", token]); return verification; },
			refreshSession: async (session) => { calls.push(["refresh", session.refresh_token]); return refresh; },
		} }) },
		"~/lib/supabaseAdmin": {},
	} });
	const cookies = {
		get: (name) => values.has(name) ? { value: values.get(name) } : undefined,
		set: (name, value, options) => { values.set(name, value); updates.push({ name, options }); },
		delete: (name) => { values.delete(name); },
	};
	return { getAccountUser, cookies, values, updates, calls };
};

test("an expired access token with a valid refresh token keeps the customer signed in", async () => {
	const user = { id: "verified-user", email: "customer@example.invalid" };
	const auth = await loadAuth({
		verification: { data: { user: null }, error: { status: 401 } },
		refresh: { data: { user, session: { access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600 } }, error: null },
	});
	assert.equal((await auth.getAccountUser(auth.cookies, true)).id, user.id);
	assert.deepEqual(auth.calls, [["verify", "expired-access"], ["refresh", "valid-refresh"]]);
	assert.equal(auth.values.get("ibuycarkeys_access_token"), "new-access");
	assert.equal(auth.values.get("ibuycarkeys_refresh_token"), "new-refresh");
	assert.ok(auth.updates.every(({ options }) => options.httpOnly && options.secure));
});

test("temporary verification and refresh failures preserve cookies and never masquerade as sign-out", async () => {
	for (const error of [new AuthRetryableFetchError("Network unavailable", 0), { status: 429 }, { status: 503 }]) {
		for (const stage of ["verification", "refresh"]) {
			const auth = await loadAuth({
				verification: { data: { user: null }, error: stage === "verification" ? error : { status: 401 } },
				refresh: { data: { user: null, session: null }, error },
			});
			await assert.rejects(auth.getAccountUser(auth.cookies));
			assert.equal(auth.values.get("ibuycarkeys_access_token"), "expired-access");
			assert.equal(auth.values.get("ibuycarkeys_refresh_token"), "valid-refresh");
			assert.equal(auth.updates.length, 0);
		}
	}
});

test("revoked refresh credentials are still rejected and cleared", async () => {
	const auth = await loadAuth({
		verification: { data: { user: null }, error: { status: 401 } },
		refresh: { data: { user: null, session: null }, error: { status: 400 } },
	});
	assert.equal(await auth.getAccountUser(auth.cookies), null);
	assert.equal(auth.values.size, 0);
});

test("session responses are private and guests never trigger profile reads", async () => {
	const { GET, profileReads } = await loadEndpoint();
	const response = await GET(context("?profile=true"));
	assert.deepEqual(await response.json(), { signedIn: false, profile: null, feedback: "You're signed in." });
	assert.equal(response.headers.get("Cache-Control"), "private, no-store");
	assert.equal(response.headers.get("Netlify-CDN-Cache-Control"), "no-store");
	assert.deepEqual(profileReads, []);
});

test("only the verified user's requested profile is loaded; tokens never reach the browser", async () => {
	const user = { id: "verified-user", email: "customer@example.invalid", access_token: "private-token" };
	const profile = { id: user.id, email: user.email, full_name: "Example Customer" };
	const { GET, profileReads } = await loadEndpoint({ user, profile });
	assert.equal((await (await GET(context())).json()).profile, null);
	assert.deepEqual(profileReads, []);
	const response = await GET(context("?profile=true&user_id=another-user"));
	assert.deepEqual(await response.json(), { signedIn: true, profile, feedback: "You're signed in." });
	assert.deepEqual(profileReads, ["verified-user"]);
});

test("session failures cannot be cached or expose internal service details", async () => {
	const { GET } = await loadEndpoint({ fails: true });
	const response = await GET(context());
	assert.equal(response.status, 503);
	assert.equal(response.headers.get("Cache-Control"), "private, no-store");
	assert.equal(response.headers.get("Netlify-CDN-Cache-Control"), "no-store");
	assert.doesNotMatch(await response.text(), /credentials|internal/);
});

test("concurrent consumers share a private request; later checks see sign-in and sign-out on the same page", async () => {
	const document = { body: {}, querySelector: () => ({}) };
	let requests = 0;
	let signedIn = false;
	const { loadAccountSession } = await loadModule("src/lib/accountClient.ts", { globals: { document }, fetch: async (url, options) => {
		requests++;
		assert.equal(url, "/api/account-session.json?profile=true");
		assert.equal(options.credentials, "same-origin");
		assert.equal(options.cache, "no-store");
		return new Response(JSON.stringify({ signedIn, profile: null, feedback: "" }));
	} });
	const first = loadAccountSession();
	assert.equal(first, loadAccountSession());
	assert.equal((await first).signedIn, false);
	signedIn = true;
	const afterSignIn = loadAccountSession();
	assert.notEqual(afterSignIn, first);
	assert.equal(afterSignIn, loadAccountSession());
	assert.equal((await afterSignIn).signedIn, true);
	signedIn = false;
	assert.equal((await loadAccountSession()).signedIn, false);
	assert.equal(requests, 3);
	document.body = {};
	assert.equal((await loadAccountSession()).signedIn, false);
	assert.equal(requests, 4);
});

test("malformed session responses are errors instead of a false signed-out result", async () => {
	const responses = [null, {}, { signedIn: "false" }, { signedIn: true, profile: null, feedback: "" }];
	let requests = 0;
	const { loadAccountSession } = await loadModule("src/lib/accountClient.ts", {
		globals: { document: { body: {}, querySelector: () => null } },
		fetch: async () => new Response(JSON.stringify(responses[requests++])),
	});
	for (let attempt = 0; attempt < 3; attempt++) await assert.rejects(loadAccountSession());
	assert.equal((await loadAccountSession()).signedIn, true);
	assert.equal(requests, 4);
});

test("a fresh sign-in check supersedes an older guest response or failure for every consumer", async () => {
	for (const previousStatus of [200, 503]) {
		let releasePrevious;
		let calls = 0;
		const updates = [];
		const { loadAccountSession, subscribeAccountSession } = await loadModule("src/lib/accountClient.ts", {
			globals: { document: { body: {}, querySelector: () => ({}) } },
			fetch: async () => {
				calls++;
				if (calls === 1) return new Promise((resolve) => { releasePrevious = resolve; });
				return new Response(JSON.stringify({ signedIn: true, profile: null, feedback: "" }));
			},
		});
		subscribeAccountSession((session) => updates.push(session.signedIn), new AbortController().signal);
		const background = loadAccountSession();
		const fresh = loadAccountSession({ fresh: true });
		assert.notEqual(fresh, background);
		assert.equal(calls, 2);
		assert.equal((await fresh).signedIn, true);
		releasePrevious(new Response(JSON.stringify({ signedIn: false, profile: null, feedback: "" }), { status: previousStatus }));
		assert.equal((await background).signedIn, true);
		assert.deepEqual(updates, [true], "The older request must not publish a false sign-out or error");
	}
});

test("a failed fresh check cannot fall back to an older guest response and prompt for sign-in", async () => {
	let releasePrevious;
	let calls = 0;
	const updates = [];
	const { loadAccountSession, subscribeAccountSession } = await loadModule("src/lib/accountClient.ts", {
		globals: { document: { body: {}, querySelector: () => null } },
		fetch: async () => ++calls === 1 ? new Promise((resolve) => { releasePrevious = resolve; }) :
			new Response("Unavailable", { status: 503 }),
	});
	subscribeAccountSession((session) => updates.push(session.signedIn), new AbortController().signal);
	const background = loadAccountSession();
	await assert.rejects(loadAccountSession({ fresh: true }));
	releasePrevious(new Response(JSON.stringify({ signedIn: false, profile: null, feedback: "" })));
	await assert.rejects(background);
	assert.deepEqual(updates, []);
});

test("account UI subscribers stay synchronized and stop updating after navigation or cancellation", async () => {
	const document = { body: {}, querySelector: () => ({}) };
	let releasePrevious;
	let calls = 0;
	const previousPageUpdates = [];
	const currentPageUpdates = [];
	const { loadAccountSession, subscribeAccountSession } = await loadModule("src/lib/accountClient.ts", {
		globals: { document },
		fetch: async () => ++calls === 1 ? new Promise((resolve) => { releasePrevious = resolve; }) :
			new Response(JSON.stringify({ signedIn: calls === 2, profile: null, feedback: "" })),
	});
	subscribeAccountSession((session) => previousPageUpdates.push(session.signedIn), new AbortController().signal);
	const previous = loadAccountSession();
	document.body = {};
	const lifecycle = new AbortController();
	subscribeAccountSession((session) => currentPageUpdates.push(session.signedIn), lifecycle.signal);
	releasePrevious(new Response(JSON.stringify({ signedIn: false, profile: null, feedback: "" })));
	await previous;
	assert.deepEqual(previousPageUpdates, [], "Responses for a removed page must not change the UI");
	assert.deepEqual(currentPageUpdates, []);
	await loadAccountSession();
	assert.deepEqual(currentPageUpdates, [true]);
	lifecycle.abort();
	await loadAccountSession();
	assert.deepEqual(currentPageUpdates, [true], "Cancelled subscriptions must not be called again");
});

test("failed account loading can be retried without treating a service failure as a guest", async () => {
	let requests = 0;
	const { loadAccountSession } = await loadModule("src/lib/accountClient.ts", {
		globals: { document: { body: {}, querySelector: () => null } },
		fetch: async (url) => {
			assert.equal(url, "/api/account-session.json");
			requests++;
			return requests === 1 ? new Response("Unavailable", { status: 503 }) :
				new Response(JSON.stringify({ signedIn: true, profile: null, feedback: "" }));
		},
	});
	await assert.rejects(loadAccountSession());
	assert.equal((await loadAccountSession()).signedIn, true);
});
