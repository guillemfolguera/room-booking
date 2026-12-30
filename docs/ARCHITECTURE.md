# Architecture

The frontend uses React, TypeScript, Vite and Tailwind CSS. Supabase project `dvyjfifecrxexdqleudj` provides PostgreSQL, Auth and Storage. Codex uses a separate project-scoped MCP credential.

## Administrator access

Office and Account share SettingsSection for draft visibility, the fixed save bar, save errors and the warning before leaving with pending edits. A successful save dismisses the bar. Both sections use FieldError for inline validation and focus the first invalid field after submission.

The authenticated Office, Account and Support sections render in [AdminLayout](../src/admin/AdminLayout.tsx). It provides the responsive sidebar, sticky header, shared gradient and a single column for page content at every viewport width. The gradient stays fixed to the viewport while the page scrolls. The layout measures the header so the room table can position its sticky headings. Portal handles authentication and passes the active section, actions and page content to the layout.

Supabase Auth handles email and password registration and bcrypt password hashing. Registration passes the initial office settings in user metadata so confirmation can finish on a different device. Once authenticated, the app reads the company and creates it only when missing. Database policies use the authenticated user ID for ownership. Subsequent changes use the company record. Supabase persists the admin session. The shared calendar accepts the same token-based links without a login. The database assigns the signed-in user as owner. Each owner can manage one company. Logos are publicly readable PNG, JPEG or WebP objects in the `company-logos` bucket. The crop editor accepts files up to 5 MB and exports a transparent 512 by 512 PNG. A new upload gets a unique path under the client UUID. The previous image is removed after a successful settings update. QR codes are generated locally with `qrcode.react`.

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

Guests open `/#/book/<token>`. The fragment stays in the browser until the app sends the token in an RPC body. The calendar uses Luxon for office-local times. The calendar subscribes to a private Supabase Broadcast channel returned by `get_calendar`. Database triggers signal changes to bookings, rooms and office settings. Messages carry no reservation details. Clients reload through the token-checked RPC after an event, on joining or rejoining, on reconnect, on tab visibility and at office midnight.

The [Netlify configuration](../netlify.toml) specifies `npm run build` and `dist/` for a future deployment. It contains no account or site identifier. Its [scheduled function](../netlify/functions/keep-supabase-awake.mts) calls [health_check](../supabase/migrations/20261226193517_health_check.sql) twice a week.

## Localization

The public site and booking platform share i18next and react-i18next. Components use translation keys. English is bundled as the fallback. Other dictionaries load on demand. The calendar uses the company language (`office.language_code`) returned by `get_calendar`. Realtime propagates changes to open sessions. Office time zones and user-entered content are independent of interface language.

To add a language, translate a copy of [en.json](../src/i18n/locales/en.json) under its language code, preserve interpolation variables, adapt plural forms and deploy the dictionary. Vite discovers JSON files automatically. Then insert the code and native name into `public.languages`. Registration and settings should query active entries ordered by `native_name`. Use the same keys for labels, validation and accessible names. Keep errors as keys in state so an open form can change languages.

### Email localization

Apply this rule to every automated product email, including account confirmation, password recovery, support and future notifications, wherever the template is hosted. When adding a language, review and translate every template. When adding a template, provide a complete English version and translations for all supported languages.

Use the recipient's language when available. If the language is unknown, the template is unavailable or any required translation is missing or blank, use English for the entire email, including the subject and action labels. Preserve user-entered content, identifiers and links. Verify both localized delivery and full English fallback for each email flow.

For support receipts, translate all fields of `receipts.en` under the same language code in [send-support-emails](../supabase/functions/send-support-emails/index.ts) and deploy the Edge Function separately.
