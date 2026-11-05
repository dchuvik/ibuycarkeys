import type { APIRoute } from "astro";
import { createClient } from "@supabase/supabase-js";
import { createMutableRedirect, setAccountSessionCookies } from "~/lib/accountAuth";
import { setActionFeedback } from "~/lib/actionFeedback";
import { getAccountDestination, getAccountReturnTo } from "~/lib/accountRedirect";

export const prerender = false;

const getEnv = (key: string) => globalThis.process?.env?.[key]?.trim() ?? import.meta.env[key]?.trim?.() ?? "";

export const POST: APIRoute = async ({ cookies, request, url }) => {
	const formData = await request.formData();
	const fullName = formData.get("fullName")?.toString().trim() ?? "";
	const email = formData.get("email")?.toString().trim().toLowerCase() ?? "";
	const password = formData.get("password")?.toString() ?? "";
	const phoneNumber = formData.get("phoneNumber")?.toString().trim() ?? "";
	const mailingAddress = formData.get("mailingAddress")?.toString().trim() ?? "";
	const city = formData.get("city")?.toString().trim() ?? "";
	const state = formData.get("state")?.toString().trim().toUpperCase() ?? "";
	const zipCode = formData.get("zipCode")?.toString().trim() ?? "";
	const returnTo = getAccountReturnTo(formData.get("returnTo"));
	const redirectWithStatus = (page: string, key: string, value: string) => {
		const destination = new URL(page, url);
		destination.searchParams.set(key, value);
		if (returnTo) destination.searchParams.set("returnTo", returnTo);
		return Response.redirect(destination, 302);
	};

	if (!fullName || !email || password.length < 8 || !phoneNumber || !mailingAddress || !city || state.length !== 2 || !/^\d{5}$/.test(zipCode)) {
		return redirectWithStatus("/register/", "error", "invalid");
	}
	const confirmationDestination = new URL("/login/", url);
	confirmationDestination.searchParams.set("confirmed", "true");
	if (returnTo) confirmationDestination.searchParams.set("returnTo", returnTo);

	const authClient = createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_ANON_KEY"), {
		auth: { autoRefreshToken: false, persistSession: false },
	});
	const { data, error } = await authClient.auth.signUp({
		email,
		password,
		options: {
			data: {
				full_name: fullName,
				phone_number: phoneNumber,
				mailing_address: mailingAddress,
				city,
				state,
				zip_code: zipCode,
			},
			emailRedirectTo: confirmationDestination.toString(),
		},
	});

	if (error) {
		return redirectWithStatus("/register/", "error", error.message.toLowerCase().includes("registered") ? "exists" : "signup");
	}

	if (data.session) {
		setAccountSessionCookies(cookies, data.session, url.protocol === "https:");
		setActionFeedback(cookies, "account-created", url.protocol === "https:");
		return createMutableRedirect(getAccountDestination(returnTo));
	}

	return redirectWithStatus("/login/", "registered", "true");
};
