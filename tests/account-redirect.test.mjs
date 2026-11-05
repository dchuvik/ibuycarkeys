import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/load-module.mjs";

const quoteReturnTo = "/?resumeQuote=true#calculator";
const account = { fullName: "Example Customer", email: "customer@example.invalid", password: "test-password",
	phoneNumber: "5550102000", mailingAddress: "123 Example Street", city: "Albany", state: "NY", zipCode: "12207" };
const makeCookies = () => {
	const values = new Map();
	return { values,
		get: (name) => values.has(name) ? { value: values.get(name) } : undefined,
		set: (name, value) => values.set(name, value),
	};
};
const context = (cookies, fields = {}) => ({ cookies, url: new URL("https://ibuycarkeys.com/api/account"),
	request: new Request("https://ibuycarkeys.com/api/account", { method: "POST", body: new URLSearchParams(fields) }) });
const loadAccount = async (action, { role = "customer", result = { data: { session: {}, user: { id: "example" } }, error: null } } = {}) => {
	const calls = [];
	const { POST } = await loadModule(`src/pages/api/account-${action}.ts`, { mocks: {
		"@supabase/supabase-js": { createClient: () => ({ auth: {
			signInWithPassword: async (options) => { calls.push(options); return result; },
			signUp: async (options) => { calls.push(options); return result; },
		} }) },
		"~/lib/accountAuth": {
			getAccountRole: async () => role,
			setAccountSessionCookies: (cookies) => cookies.set("access", "test-session"),
			createMutableRedirect: (location) => new Response(null, { status: 302, headers: { Location: location } }),
		},
	} });
	return { POST, calls };
};

test("quote return paths keep their query and fragment for customers and admins, including already signed-in redirects", async () => {
	const { getAccountReturnTo, getAccountDestination } = await loadModule("src/lib/accountRedirect.ts");
	assert.equal(getAccountReturnTo(quoteReturnTo), quoteReturnTo);
	for (const role of ["customer", "admin"]) assert.equal(getAccountDestination(quoteReturnTo, role), quoteReturnTo);
	assert.equal(getAccountDestination(null, "customer"), "/account/");
	assert.equal(getAccountDestination(null, "admin"), "/admin/");
	assert.equal(getAccountDestination("/account/", "admin"), "/account/");
});

test("return paths reject external origins, backslashes, and control characters", async () => {
	const { getAccountReturnTo, getAccountDestination } = await loadModule("src/lib/accountRedirect.ts");
	const invalid = [null, undefined, "", 42, {}, "https://outside.example", "//outside.example", "///outside.example",
		"/\\outside.example", "javascript:alert(1)", "account/", "/" + String.fromCharCode(10) + "/outside.example"];
	for (const value of invalid) {
		assert.equal(getAccountReturnTo(value), null);
		assert.equal(getAccountDestination(value), "/account/");
		assert.equal(getAccountDestination(value, "admin"), "/admin/");
	}
});

test("sign-in from Send Quote resumes the quote for both customer and admin accounts", async () => {
	for (const role of ["customer", "admin"]) {
		const { POST } = await loadAccount("login", { role });
		const cookies = makeCookies();
		const response = await POST(context(cookies, { email: account.email, password: account.password, returnTo: quoteReturnTo }));
		assert.equal(response.status, 302);
		assert.equal(response.headers.get("Location"), quoteReturnTo);
		assert.equal(cookies.values.get("access"), "test-session");
	}
});

test("ordinary sign-in retains the default dashboard and never redirects off site", async () => {
	for (const role of ["customer", "admin"]) {
		for (const returnTo of ["", "https://outside.example", "/\\outside.example"]) {
			const { POST } = await loadAccount("login", { role });
			const response = await POST(context(makeCookies(), { email: account.email, password: account.password, returnTo }));
			assert.equal(response.headers.get("Location"), role === "admin" ? "/admin/" : "/account/");
		}
	}
});

test("failed sign-in preserves the quote destination for the next attempt", async () => {
	const { POST } = await loadAccount("login", { result: { data: {}, error: {} } });
	const response = await POST(context(makeCookies(), { email: account.email, password: "wrong-password", returnTo: quoteReturnTo }));
	const destination = new URL(response.headers.get("Location"));
	assert.equal(destination.pathname, "/login/");
	assert.equal(destination.searchParams.get("error"), "invalid");
	assert.equal(destination.searchParams.get("returnTo"), quoteReturnTo);
});

test("registration validation keeps the quote destination without creating an account", async () => {
	const { POST, calls } = await loadAccount("register");
	const response = await POST(context(makeCookies(), { ...account, password: "short", returnTo: quoteReturnTo }));
	const destination = new URL(response.headers.get("Location"));
	assert.equal(destination.pathname, "/register/");
	assert.equal(destination.searchParams.get("error"), "invalid");
	assert.equal(destination.searchParams.get("returnTo"), quoteReturnTo);
	assert.equal(calls.length, 0);
});

test("registration errors keep the quote destination when the customer must try again or sign in", async () => {
	const { POST } = await loadAccount("register", { result: { error: { message: "Account already registered" } } });
	const response = await POST(context(makeCookies(), { ...account, returnTo: quoteReturnTo }));
	const destination = new URL(response.headers.get("Location"));
	assert.equal(destination.searchParams.get("error"), "exists");
	assert.equal(destination.searchParams.get("returnTo"), quoteReturnTo);
});

test("registration resumes the quote once a session is established", async () => {
	const { POST } = await loadAccount("register");
	const response = await POST(context(makeCookies(), { ...account, returnTo: quoteReturnTo }));
	assert.equal(response.headers.get("Location"), quoteReturnTo);
});

test("email confirmation and the pending-verification sign-in page keep the quote destination", async () => {
	const { POST, calls } = await loadAccount("register", { result: { data: { session: null }, error: null } });
	const response = await POST(context(makeCookies(), { ...account, returnTo: quoteReturnTo }));
	const destination = new URL(response.headers.get("Location"));
	assert.equal(destination.pathname, "/login/");
	assert.equal(destination.searchParams.get("registered"), "true");
	assert.equal(destination.searchParams.get("returnTo"), quoteReturnTo);
	const emailDestination = new URL(calls[0].options.emailRedirectTo);
	assert.equal(emailDestination.origin, "https://ibuycarkeys.com");
	assert.equal(emailDestination.pathname, "/login/");
	assert.equal(emailDestination.searchParams.get("confirmed"), "true");
	assert.equal(emailDestination.searchParams.get("returnTo"), quoteReturnTo);
});
