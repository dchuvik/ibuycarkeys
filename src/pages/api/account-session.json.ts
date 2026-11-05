import type { APIRoute } from "astro";
import { getAccountProfile, getAccountUser } from "~/lib/accountAuth";
import { consumeActionFeedback } from "~/lib/actionFeedback";

export const prerender = false;

export const GET: APIRoute = async ({ cookies, url }) => {
	const headers = {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "private, no-store",
		"Netlify-CDN-Cache-Control": "no-store",
	};
	try {
		const user = await getAccountUser(cookies, url.protocol === "https:");
		const profile = user && url.searchParams.get("profile") === "true" ? await getAccountProfile(user.id) : null;
		return new Response(JSON.stringify({
			signedIn: Boolean(user),
			profile,
			feedback: consumeActionFeedback(cookies),
		}), { headers });
	} catch {
		return new Response(JSON.stringify({ error: "Your account could not be loaded. Please try again." }), {
			status: 503, headers,
		});
	}
};
