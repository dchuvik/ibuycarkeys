# HyperDrive

HyperDrive is a free theme for the Astro framework, designed to provide a beautiful and functional starting point for your next car dealer website. Whether you're selling Cars, Bikes or Boats, or any other similar product, HyperDrive has you covered with its clean design and easy-to-use components.

## 🌟 About HyperDrive

HyperDrive is perfect for car dealers looking to create a modern, responsive website. It features a range of premade pages and components that can be easily customized to fit your brand. The theme is built with Astro, ensuring fast load times and excellent performance.

## 🛠️ Technologies Used

-   **Astro**: The core framework for building fast, content-focused websites.
-   **TailwindCSS**: A utility-first CSS framework for rapid UI development.
-   **Embla Carousel**: A modern slider library for creating responsive sliders.

## 🚀 Installation and Deployment

To get started with HyperDrive, follow these steps:

1. **Clone HyperDrive**:

    ```sh
    git clone https://github.com/wpinfusion/astro-hyperdrive.git
    ```

2. **Install Dependencies**:

    ```sh
    npm install
    ```

3. **Run Development Server**:

    ```sh
    npm run dev
    ```

4. **Build for Production**:

    ```sh
    npm run build
    ```

## Account and admin setup

The site uses Supabase Auth for customer and admin accounts. Configure these server environment variables:

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
```

Apply the migrations in `supabase/migrations`, including
`20260730_add_user_accounts_and_quote_ownership.sql`.

Create the first admin as a normal account at `/register/`, then promote that account in the Supabase SQL Editor:

```sql
update public.profiles
set role = 'admin', updated_at = now()
where email = 'admin@example.com';
```

The admin can then sign in at `/admin/` with that account. `ADMIN_PASSWORD` is no longer used.

## Quote status emails

Approving or rejecting a quote saves its status and sends the customer an email through Resend.
Approval automatically generates a PDF invoice on the server and attaches it to the email.
The invoice includes the saved customer details, quote reference, payout, key count, and
quote summary, with extra pages for long summaries. Rejection emails have no attachment.
Both actions send directly from the admin without opening a mail app or downloading files.
Configure these server environment variables:

```text
RESEND_API_KEY=your_resend_api_key
RESEND_FROM="I Buy Car Keys <quotes@your-verified-domain.com>"
# Optional copy of each customer email:
ADMIN_EMAIL=admin@example.com
```

Use a Resend API key with sending permission and a sender address on a domain verified in Resend.
For local development, set these in `.env` and restart the dev server after changing them.

For the live Netlify site, add the variables under **Project configuration > Environment variables**.
Include the **Functions** scope and the **Production** deploy context, then redeploy the site.
The local `.env` file is ignored by Git, and variables in `netlify.toml` are not available to
serverless functions. See [Netlify's function environment variable documentation](https://docs.netlify.com/build/functions/environment-variables/).

If email sending fails, the quote status remains saved. After fixing the email configuration,
click **Approve** or **Reject** again for the same quote to retry its email. Repeating the same
status does not adjust inventory again.

In **Admin > Quote form**, open **View order details**, choose **Delete**, and confirm to
permanently remove the quote and its line items, including from the customer's quote history.
Only authenticated admins can delete quotes. Deletion does not send an email or change
catalog inventory, including for approved quotes. The list and status counts update after
the server confirms deletion; failures leave the quote available to retry.

## Contact emails

Contact emails use the same `RESEND_API_KEY` and `RESEND_FROM` settings as quote emails.
Set `ADMIN_EMAIL` to the inbox that should receive new-message alerts, with the Netlify
**Functions** scope and **Production** context. Redeploy after changing these settings.

After a contact submission is saved, the server sends an alert to `ADMIN_EMAIL`, with the
customer's address as Reply-To and a link to the admin dashboard. A notification failure
does not discard the saved message; check the Netlify function logs for the failure reason.
Contact alerts no longer use Netlify Forms notifications.

The contact endpoint checks a hidden text honeypot and rejects HTML or links in names,
names over 100 characters, and phone numbers over 50 characters before saving or emailing.
International names and links in the message body are allowed. These checks reduce basic
bot spam; they do not identify every marketing submission. Existing messages are retained.

### Contact bot protection (Cloudflare Turnstile)

Create a free [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)
in Cloudflare with **Managed** mode, hostname `ibuycarkeys.com`, and pre-clearance disabled.
This does not require changing DNS, nameservers, or Netlify hosting.
Add both environment variables to Netlify's **Production** context and include **Functions** scope:

```text
TURNSTILE_SITE_KEY=the_widget_site_key
TURNSTILE_SECRET_KEY=the_widget_secret_key
```

The site key is public; leave **Contains secret values** unchecked for it. Keep the secret key
marked secret. Redeploy after saving both. For a different host, add that hostname to the widget;
configure preview contexts separately with a separate widget if needed. Keep production keys
out of untrusted deploy previews. No key belongs in Git or a chat message.

Until either key is set, the existing honeypot and field checks remain active without Turnstile.
Once either is set, incomplete configuration blocks submissions instead of bypassing protection.
Both keys enable a browser challenge on the contact form. The server verifies each single-use
token with Cloudflare and checks the hostname and `contact` action **before** saving a message
or sending an alert. Missing, invalid, or expired tokens and verification outages cannot save
or send. The browser preserves entered text on failure and refreshes the challenge after an
attempt so a consumed token can be retried. JavaScript is required when Turnstile is enabled.

Turnstile reduces automated abuse; it does not classify marketing or prevent every human
submission. Existing messages are not removed, and customer messages are not filtered by
language, email provider, or broad keywords.

In **Admin > Contact form**, click **Reply**, enter your response, and choose **Send reply**.
The server uses the saved contact's email address, includes the original message, and marks
the message as **replied** only after Resend accepts the email. Opening or closing the draft
does not change its status. If `ADMIN_EMAIL` is set, it receives a copy of the reply and is
used as the Reply-To address so customer follow-ups reach your inbox.

Failed sends leave the draft editable. Retrying an identical reply uses Resend's idempotency
key to avoid duplicates within its 24-hour window. If sending succeeds but saving the status
fails, the admin shows a warning without claiming the email failed. No database migration
is required for this integration.

In **Admin > Contact form**, choose **Delete** on a message and confirm to permanently
remove it. Only authenticated admins can delete messages. The list and counts update after
the server confirms deletion; failed deletes leave the message available to retry.

## Action feedback

The shared toast system in `src/lib/toast.ts` reports progress, success, warnings, and errors
for admin actions, quote-cart changes and submissions, contact messages, account forms,
and clipboard actions. Notifications remain visible across client-side
navigation. Success notices dismiss after eight seconds, with the timer paused during
hover or keyboard focus; warnings and errors remain until dismissed. Failed contact
submissions retain the entered message for retry. Permanent deletions still require confirmation.

After a quote is saved successfully, the details form closes and a centered "Quote sent!"
confirmation stays open until the customer chooses Done, closes it, or presses Escape.
Failed submissions keep the entered details available for retry and never show the success popup.

## Public catalog loading

The homepage, Supported Makes, and About Us are prerendered as static HTML, so menu navigation
does not wait for Supabase. Supported Makes loads its current list from the same public catalog
endpoint as the homepage, with a retry control if loading fails. The shared logo is a separate
cached asset instead of two embedded copies in every page. Fingerprinted Astro assets are cached
for a year; HTML revalidates so deployments do not leave visitors using day-old pages.

Account labels and quote-form autofill load in the background from `/api/account-session.json`.
The header and quote builder share requests that are still in progress. Send Quote checks the
current session again, and returning to the tab refreshes the account link, so signing in or out
in another tab does not leave the quote flow using an old session result. Profile data is requested
only when the quote builder is present, and account responses are private and never cached by the browser
or CDN. Quote submission waits for the account check; returning from sign-in still restores the
saved cart and fills the customer's details. Account and admin pages and all protected APIs
continue to verify authentication on the server. The Contact page remains server-rendered to
read its Turnstile configuration from the Functions environment at request time.

Signing in from Send Quote returns customers and admins to their saved cart and automatically
reopens the quote details form. The quote destination is retained when switching between sign-in
and registration, retrying authentication, or confirming a new account by email. Ordinary sign-in
still opens the appropriate dashboard when no return destination was supplied. Return destinations
are restricted to paths on this site.

The header and quote builder share session updates. A sign-in detected after returning to an open
quote tab replaces its sign-in prompt with the account quote form. Send Quote checks the current
session even when an older background request is pending; that older response cannot overwrite
the new result or show a stale sign-in prompt.

The homepage renders its shell, quote builder, saved-cart controls, and catalog placeholders
without reading the catalog database. After the first browser frame, the catalog automatically
loads all active keys from `/api/key-catalog.json`. That endpoint performs one catalog read and
returns only public product fields; inventory and account data are excluded. Successful data
is cached by the browser and Netlify CDN for 60 seconds and supports ETag revalidation.
Catalog edits may take up to a minute to appear in a freshly requested catalog. An already
open page keeps its loaded list until navigation or refresh.

Search, make/type filters, and price sorting operate on the entire dataset before rendering.
The view initially creates 30 cards and appends batches of 30 automatically near the bottom
of its scroll area. Images are lazy loaded with reserved dimensions. There is no Load more
button. Key selection passes one product to the quote builder rather than embedding a second
copy of every item in a hidden select. Homepage make/key statistics update from the same data.

If data cannot be loaded, the catalog shows an error and a retry control; the saved quote cart
remains usable. Errors are not cached, and a failed live catalog read never substitutes sample
prices. Event handlers and observers are cleaned up during Astro client navigation.

## 📂 Project Structure

Inside of your HyperDrive project, you'll see the following folders and files:

```text
/
├── public/
│   └── favicon.svg
├── src/
│   ├── assets/
│   ├── components/
│   ├── layouts/
│   │   └── Layout.astro
│   ├── pages/
│   │   ├── index.astro
│   └── styles/
└── package.json
```

## 📄 Premade Pages

-   Home
-   Cars
-   Blog
-   Contact
-   About Us
-   Services
-   404

## 🛠️ Quick start

To start adding your cars, go to /content/cars and add your car data in a markdown (.mdx) file. Each car should have a unique slug, title, and other relevant details like price, description, and images. Refer to the `example.mdx` file or any of the existing car examples for the required structure.

## 👀 Stuck?

If you have any questions or need help with HyperDrive, feel free to reach out to me at info@wpinfusion.com, or open an issue on the [HyperDrive GitHub repository](https://github.com/wpinfusion/astro-hyperdrive)
