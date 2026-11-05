import type { APIRoute } from "astro";
import { createClient } from "@supabase/supabase-js";
import { createMutableRedirect, getAccountRole, setAccountSessionCookies } from "~/lib/accountAuth";
import { setActionFeedback } from "~/lib/actionFeedback";
import { getAccountDestination, getAccountReturnTo } from "~/lib/accountRedirect";

export const prerender = false;

const getEnv = (key: string) => globalThis.process?.env?.[key]?.trim() ?? import.meta.env[key]?.trim?.() ?? "";

export const GET: APIRoute = ({ url }) => Response.redirect(new URL("/login/", url), 302);

export const POST: APIRoute = async ({ cookies, request, url }) => {
	const formData = await request.formData();
	const email = formData.get("email")?.toString().trim().toLowerCase() ?? "";
	const password = formData.get("password")?.toString() ?? "";
	const returnTo = getAccountReturnTo(formData.get("returnTo"));
	const authClient = createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_ANON_KEY"), {
		auth: { autoRefreshToken: false, persistSession: false },
	});
	const { data, error } = await authClient.auth.signInWithPassword({ email, password });

	if (error || !data.session) {
		const destination = new URL("/login/", url);
		destination.searchParams.set("error", "invalid");
		if (returnTo) destination.searchParams.set("returnTo", returnTo);
		return Response.redirect(destination, 302);
	}

	setAccountSessionCookies(cookies, data.session, url.protocol === "https:");
	const accountRole = data.user ? await getAccountRole(data.user.id) : "customer";
	setActionFeedback(cookies, "signed-in", url.protocol === "https:");
	return createMutableRedirect(getAccountDestination(returnTo, accountRole));
};
