const redirectOrigin = "https://account-redirect.invalid";

export const getAccountReturnTo = (value: unknown): string | null => {
	if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
	try {
		const destination = new URL(value, redirectOrigin);
		if (destination.origin !== redirectOrigin) return null;
		return `${destination.pathname}${destination.search}${destination.hash}`;
	} catch {
		return null;
	}
};

export const getAccountDestination = (returnTo: unknown, role: "admin" | "customer" = "customer") =>
	getAccountReturnTo(returnTo) ?? (role === "admin" ? "/admin/" : "/account/");
