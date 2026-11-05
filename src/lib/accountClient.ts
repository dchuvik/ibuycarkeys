import type { AccountProfile } from "~/lib/accountAuth";

export type AccountSession = {
	signedIn: boolean;
	profile: AccountProfile | null;
	feedback: string;
};

type AccountRequest = { promise: Promise<AccountSession>; pending: boolean };
const requests = new WeakMap<HTMLElement, AccountRequest>();
const subscribers = new WeakMap<HTMLElement, Set<(session: AccountSession) => void>>();

export const subscribeAccountSession = (listener: (session: AccountSession) => void, signal: AbortSignal) => {
	if (signal.aborted) return;
	const page = document.body;
	const listeners = subscribers.get(page) ?? new Set<(session: AccountSession) => void>();
	subscribers.set(page, listeners);
	listeners.add(listener);
	signal.addEventListener("abort", () => listeners.delete(listener), { once: true });
};

export const loadAccountSession = ({ fresh = false } = {}): Promise<AccountSession> => {
	// Share only requests in progress. Sign-in can change while this page is open.
	const page = document.body;
	const current = requests.get(page);
	if (!fresh && current?.pending) return current.promise;
	const includeProfile = Boolean(document.querySelector("[data-signed-in]"));
	const request: Promise<AccountSession> = (async () => {
		const response = await fetch(`/api/account-session.json${includeProfile ? "?profile=true" : ""}`, {
			credentials: "same-origin",
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) throw new Error("Your account could not be loaded. Please try again.");
		const session = await response.json();
		if (typeof session?.signedIn !== "boolean") throw new Error("Your account could not be loaded. Please try again.");
		return session as AccountSession;
	})().then((session) => {
		// A user-triggered check can supersede an older guest response or failure.
		const latest = requests.get(page);
		if (latest && latest.promise !== request) return latest.promise;
		if (document.body === page) {
			for (const listener of subscribers.get(page) ?? []) listener(session);
		}
		return session;
	}, (error) => {
		const latest = requests.get(page);
		if (latest && latest.promise !== request) return latest.promise;
		throw error;
	}).finally(() => {
		const latest = requests.get(page);
		if (latest?.promise === request) latest.pending = false;
	});
	requests.set(page, { promise: request, pending: true });
	return request;
};
