import type { AstroCookies } from "astro";
import type { AuthError, User } from "@supabase/supabase-js";
import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "~/lib/supabaseAdmin";

export const accountAccessCookieName = "ibuycarkeys_access_token";
export const accountRefreshCookieName = "ibuycarkeys_refresh_token";

const getEnv = (key: string) => globalThis.process?.env?.[key]?.trim() ?? import.meta.env[key]?.trim?.() ?? "";

const getAuthClient = () =>
	createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_ANON_KEY"), {
		auth: {
			autoRefreshToken: false,
			persistSession: false,
		},
	});

const isTemporaryAuthError = (error: AuthError | null) =>
	isAuthRetryableFetchError(error) || error?.status === 429 || (error?.status ?? 0) >= 500;

const cookieOptions = (secure: boolean) => ({
	httpOnly: true,
	path: "/",
	sameSite: "lax" as const,
	secure,
});

export const createMutableRedirect = (location: string, status = 302) =>
	new Response(null, {
		status,
		headers: new Headers({ Location: location }),
	});

export const setAccountSessionCookies = (
	cookies: AstroCookies,
	session: { access_token: string; refresh_token: string; expires_in?: number },
	secure: boolean,
) => {
	cookies.set(accountAccessCookieName, session.access_token, {
		...cookieOptions(secure),
		maxAge: session.expires_in ?? 60 * 60,
	});
	cookies.set(accountRefreshCookieName, session.refresh_token, {
		...cookieOptions(secure),
		maxAge: 60 * 60 * 24 * 30,
	});
};

export const clearAccountSessionCookies = (cookies: AstroCookies) => {
	cookies.delete(accountAccessCookieName, { path: "/" });
	cookies.delete(accountRefreshCookieName, { path: "/" });
};

export const getAccountUser = async (
	cookies: AstroCookies,
	secure = false,
): Promise<User | null> => {
	const accessToken = cookies.get(accountAccessCookieName)?.value;
	const refreshToken = cookies.get(accountRefreshCookieName)?.value;
	if (!accessToken && !refreshToken) return null;
	const authClient = getAuthClient();

	if (accessToken) {
		const { data, error } = await authClient.auth.getUser(accessToken);
		if (data.user) {
			return data.user;
		}
		if (isTemporaryAuthError(error)) throw error;
	}

	if (!refreshToken) {
		return null;
	}

	const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
	// An outage is not a revoked session. Preserve cookies so the same sign-in can retry.
	if (isTemporaryAuthError(error)) throw error;
	if (error || !data.session || !data.user) {
		clearAccountSessionCookies(cookies);
		return null;
	}

	setAccountSessionCookies(cookies, data.session, secure);
	return data.user;
};

export const getAccountRole = async (userId: string) => {
	const { data } = await getSupabaseAdmin().from("profiles").select("role").eq("id", userId).maybeSingle();
	return data?.role === "admin" ? "admin" : "customer";
};

export type AccountProfile = {
	id: string;
	email: string;
	full_name: string | null;
	phone_number: string | null;
	mailing_address: string | null;
	city: string | null;
	state: string | null;
	zip_code: string | null;
	role: "customer" | "admin";
};

export const getAccountProfile = async (userId: string): Promise<AccountProfile | null> => {
	const { data } = await getSupabaseAdmin()
		.from("profiles")
		.select("id, email, full_name, phone_number, mailing_address, city, state, zip_code, role")
		.eq("id", userId)
		.maybeSingle();
	return (data as AccountProfile | null) ?? null;
};

export const isAdminAccount = async (cookies: AstroCookies, secure = false) => {
	const user = await getAccountUser(cookies, secure);
	return Boolean(user && (await getAccountRole(user.id)) === "admin");
};
