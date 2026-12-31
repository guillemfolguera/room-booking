# Architecture

The frontend uses React, TypeScript, Vite and Tailwind CSS. Supabase project `dvyjfifecrxexdqleudj` provides PostgreSQL, Auth and Storage. Codex uses a separate project-scoped MCP credential.

## Production deployment checklist

Use the final HTTPS origin in place of `https://app.example.com`. If the first release uses a Netlify subdomain, repeat the domain and redirect checks when switching to the product domain.

### Netlify and Supabase

- [ ] Document retention purposes and periods for archived companies, registration addresses, bookings, logos and support data. Review manual erasure and verify account closure and re-registration with disposable accounts.

- [ ] Choose the product name and domain. Update the app title and description in all locales. Connect the GitHub repository to Netlify, deploy the intended `main` commit and verify DNS, HTTPS and the primary domain.
- [ ] Use Node.js 24 and the [Netlify build settings](../netlify.toml). Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable key) for both builds and Functions. Keep private credentials out of the frontend. Verify the scheduled [database health check](../netlify/functions/keep-supabase-awake.mts).
- [ ] Compare the release with the target Supabase project. Apply pending migrations and deploy changed Edge Functions separately. Verify `send-auth-emails`, `send-password-recovery`, `send-support-emails` and `brevo-delivery`, their secrets and the support webhook Vault entries.
- [ ] In Supabase Auth → URL Configuration, set Site URL to `https://app.example.com`. Allow the exact redirects `https://app.example.com/` and `https://app.example.com/reset-password`. Verify a direct visit to the reset route loads the app. Review local and preview origins separately from production.

### Google and Microsoft

- [ ] In Google Auth Platform → Branding, replace the provisional personal Gmail address in User support email with the product support mailbox once it is active. If the mailbox is hosted outside Google Workspace, use a Google Account registered with that address and add it as a project editor or owner, or select an eligible Google Group. Check Developer contact information separately and keep the address monitored for Google project notices. See [Google Auth Platform settings](https://support.google.com/cloud/answer/15544987).

- [ ] Google Auth Platform → Clients → Web application → Authorized JavaScript origins. Add `https://app.example.com`. Remove `http://localhost:5173` and `http://127.0.0.1:5173` from the production client. Check the final app name, authorized domains, audience and publishing status before opening access beyond test users.
- [ ] For both Google Authorized redirect URIs and Microsoft Entra Web redirect URIs, use `https://dvyjfifecrxexdqleudj.supabase.co/auth/v1/callback` for the current Supabase project. This callback stays the same when only the frontend domain changes.
- [ ] Complete [provider setup](#social-sign-in) in Microsoft Entra and Supabase. Check that Google and Azure are enabled with valid credentials and both buttons can be used on login and registration.

### Email and launch tests

- [ ] Set up a working support mailbox and authenticate the sending domain in Brevo using its DNS records. Verify the production senders. Replace the provisional Gmail address in Supabase Edge Function secrets. Set `AUTH_EMAIL_FROM` and `RECOVERY_EMAIL_FROM` to the product's noreply sender and `SUPPORT_EMAIL_FROM` and `SUPPORT_EMAIL_TO` to the support mailbox.
- [ ] Verify Confirm Email, the signed [Auth email hook](#auth-email) and the [Brevo delivery webhook](#brevo-delivery-webhook). With test mailboxes, check signup → confirmation → admin, password recovery → new password → admin, and that links return to the production domain. Check sender addresses and localized copy.
- [ ] Test Google and Microsoft with real accounts. Check first-time company setup, returning login, linking an existing verified email account to the same company, and password restrictions for social-only accounts.
- [ ] Submit a support ticket from a separate mailbox. Check customer delivery, the support blind copy, the customer status in the private outbox and Reply All threading from the support mailbox.
- [ ] Run the [admin and Realtime checks](../README.md#realtime-regression-test) with disposable test data. Generate booking links and QR codes on the final host, open them signed out and verify live updates across two sessions and isolation between companies.

## Administrator access

Office and Account share SettingsSection for draft visibility, the fixed save bar, save errors and the warning before leaving with pending edits. A successful save dismisses the bar. Both sections use FieldError for inline validation and focus the first invalid field after submission.

The authenticated Office, Account and Support sections render in [AdminLayout](../src/admin/AdminLayout.tsx). It provides the responsive sidebar, sticky header, shared gradient and a single column for page content at every viewport width. The gradient stays fixed to the viewport while the page scrolls. The layout measures the header so the room table can position its sticky headings. Portal handles authentication and passes the active section, actions and page content to the layout.

Supabase Auth handles email and password registration and bcrypt password hashing. Registration passes the initial office settings in user metadata so confirmation can finish on a different device. Once authenticated, the app reads the company and creates it only when missing. Database policies use the authenticated user ID for ownership. Subsequent changes use the company record. Supabase persists the admin session. The shared calendar accepts the same token-based links without a login. The database assigns the signed-in user as owner. Each owner can manage one company. Logos are publicly readable PNG, JPEG or WebP objects in the `company-logos` bucket. The crop editor accepts files up to 5 MB and exports a transparent 512 by 512 PNG. A new upload gets a unique path under the client UUID. The previous image is removed after a successful settings update. QR codes are generated locally with `qrcode.react`.

## Social sign-in

The login and registration forms show Google and Microsoft buttons above the email form. Each button becomes available when its provider is enabled in Supabase Auth. Google and Microsoft (Azure) use the app root as the return destination and request the email scope. A new administrator completes company name and language after OAuth. A returning administrator opens the existing company. Accounts with an email identity retain password access when another identity is linked.

Configure each OAuth client in its provider console with the Web redirect URI `https://dvyjfifecrxexdqleudj.supabase.co/auth/v1/callback`. In Microsoft Entra, select organizational and personal accounts and enable the optional `xms_edov` ID token claim. In Supabase Auth Providers, enter the respective client IDs and secrets and enable each provider. Keep email verification checks enabled. Register each application origin in Supabase's redirect allowlist.

## Auth email

The Supabase Auth Send Email Hook calls [send-auth-emails](../supabase/functions/send-auth-emails/index.ts) synchronously. Auth signs the request and owns the verification token, expiry and redirect allowlist. The Edge Function verifies the signature and handles signup confirmation, invitations, magic links, email changes and reauthentication. It forwards only recovery requests, with their original signature, to [send-password-recovery](../supabase/functions/send-password-recovery/index.ts). The recovery function verifies the signature and sends its own template through Brevo. Both flows send plain text and use no queue or Cron. Optional Auth security notifications are disabled in the configured project.

Set AUTH_EMAIL_HOOK_SECRET, AUTH_EMAIL_FROM and RECOVERY_EMAIL_FROM as Edge Function secrets and reuse BREVO_API_KEY. The functions verify the same Auth hook signing secret. Enable Confirm Email in Supabase Auth and configure the site URL and redirect allowlist for each environment. Both sender settings currently use the provisional Gmail address. The configured project allows local Vite URLs on port 5173. Add the public app root and `/reset-password` URLs before launch. The recovery page requires a Supabase password recovery session and accepts old recovery URLs. Both flows select the language stored at signup, with English as fallback. Verify signup and password recovery links from a real mailbox when changing the sender or redirect URLs.

## Support email

The [support email dispatch migration](../supabase/migrations/20261230030000_dispatch_only_new_support_ticket.sql) uses an asynchronous `pg_net` webhook after commit to invoke the [Edge Function](../supabase/functions/send-support-emails/index.ts). The authenticated payload contains the ticket UUID. The worker atomically claims that ticket once and uses the UUID as the Brevo idempotency key.

The [shared support email migration](../supabase/migrations/20261229235500_shared_support_email.sql) queues one receipt addressed to the confirmed requester. SUPPORT_EMAIL_FROM is the sender. SUPPORT_EMAIL_TO is the Reply-To and receives a blind copy unless it matches the requester. The receipt includes the title, original message and short reference in the company language with English fallback. If the requester has no confirmed address, only support receives an internal notice.

Each webhook processes only its own ticket. Failed sends remain visible in the outbox for review. Supabase runs no periodic checks or automatic send retries. Brevo manages delivery after acceptance.

Support delivery is enabled on the configured project. Staff should use Reply All on the blind copy and check that only the requester is addressed. Verify threading with distinct mailboxes when setting up the support domain.

To enable delivery in an environment:

1. Apply the support email migrations and deploy the `send-support-emails` Edge Function using its checked-in configuration.
2. Verify a sender in Brevo and set `BREVO_API_KEY`, `SUPPORT_EMAIL_FROM`, `SUPPORT_EMAIL_TO` and `SUPPORT_EMAIL_WORKER_SECRET` as Edge Function secrets. Use an independently generated high-entropy worker secret.
3. Store the Supabase API URL in Vault as `support_email_project_url` and the matching worker secret as `support_email_worker_secret`. Adding both Vault entries enables webhook dispatch.
4. Submit a test request from a separate confirmed address. Verify receipt in both mailboxes and check the reply recipient and thread in the mail interface used by support staff.

### Brevo delivery webhook

Deploy [brevo-delivery](../supabase/functions/brevo-delivery/index.ts) with a dedicated BREVO_DELIVERY_SECRET. Configure a transactional email webhook in Brevo for the function URL with matching bearer authentication, batching disabled and events delivered, deferred, softBounce, hardBounce, invalid and blocked. The webhook is configured on the connected account. It excludes opens and clicks.

The sender includes the request UUID in X-Mailin-custom so callbacks can arrive before the send response. The receiver falls back to the provider message ID when this header is missing. Only callbacks for the requester update the outbox status. An event does not trigger a resend.

## Shared calendar

The frontend must pass the link token in the body of each Supabase RPC request. Keep the token out of logs. The database resolves the company from that token.

- `get_calendar` returns the office settings, active rooms and visible bookings for a time range.
- `save_booking` creates a reservation or edits the specified booking ID.
- `archive_booking` cancels a visible booking by marking it archived.

Guests open `/calendar/<token>` in every language. Old `/#/book/<token>` links remain supported. Netlify rewrites `/calendar` and `/calendar/*` to the app shell. The host now receives the token in the request path. Exclude calendar paths from analytics and redact tokens in access logs. Netlify sets `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow` for calendar links. The calendar uses Luxon for office-local times. The calendar subscribes to a private Supabase Broadcast channel returned by `get_calendar`. Database triggers signal changes to bookings, rooms and office settings. Messages carry no reservation details. Clients reload through the token-checked RPC after an event, on joining or rejoining, on reconnect, on tab visibility and at office midnight.

The [Netlify configuration](../netlify.toml) specifies `npm run build` and `dist/` for a future deployment. It contains no account or site identifier. Its [scheduled function](../netlify/functions/keep-supabase-awake.mts) calls [health_check](../supabase/migrations/20261226193517_health_check.sql) twice a week.

## Localization

The public site and booking platform share i18next and react-i18next. Components use translation keys. English is bundled as the fallback. Other dictionaries load on demand. The calendar uses the company language (`office.language_code`) returned by `get_calendar`. Realtime propagates changes to open sessions. Office time zones and user-entered content are independent of interface language.

To add a language, translate a copy of [en.json](../src/i18n/locales/en.json) under its language code, preserve interpolation variables, adapt plural forms and deploy the dictionary. Vite discovers JSON files automatically. Then insert the code and native name into `public.languages`. Registration and settings should query active entries ordered by `native_name`. Use the same keys for labels, validation and accessible names. Keep errors as keys in state so an open form can change languages.

### Email localization

Apply this rule to every automated product email, including account confirmation, password recovery, support and future notifications, wherever the template is hosted. When adding a language, review and translate every template. When adding a template, provide a complete English version and translations for all supported languages.

Use the recipient's language when available. If the language is unknown, the template is unavailable or any required translation is missing or blank, use English for the entire email, including the subject and action labels. Preserve user-entered content, identifiers and links. Verify both localized delivery and full English fallback for each email flow.

For support receipts, translate all fields of `receipts.en` under the same language code in [send-support-emails](../supabase/functions/send-support-emails/index.ts) and deploy the Edge Function separately.
