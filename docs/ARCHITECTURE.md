# Architecture

The frontend uses React, TypeScript, Vite and Tailwind CSS. Supabase project `dvyjfifecrxexdqleudj` provides PostgreSQL, Auth and Storage. Codex uses a separate project-scoped MCP credential.

## Administrator access

Office and Account share SettingsSection for draft visibility, the fixed save bar, save errors and the warning before leaving with pending edits. A successful save dismisses the bar. Both sections use FieldError for inline validation and focus the first invalid field after submission.

The authenticated Office, Account and Support sections render in [AdminLayout](../src/admin/AdminLayout.tsx). It provides the responsive sidebar, sticky header, shared gradient and a single column for page content at every viewport width. The gradient stays fixed to the viewport while the page scrolls. The layout measures the header so the room table can position its sticky headings. Portal handles authentication and passes the active section, actions and page content to the layout.

Supabase Auth handles email and password registration and bcrypt password hashing. Registration passes the initial office settings in user metadata so confirmation can finish on a different device. Once authenticated, the app reads the company and creates it only when missing. Database policies use the authenticated user ID for ownership. Subsequent changes use the company record. Supabase persists the admin session. The shared calendar accepts the same token-based links without a login. The database assigns the signed-in user as owner. Each owner can manage one company. Logos are publicly readable PNG, JPEG or WebP objects in the `company-logos` bucket. The crop editor accepts files up to 5 MB and exports a transparent 512 by 512 PNG. A new upload gets a unique path under the client UUID. The previous image is removed after a successful settings update. QR codes are generated locally with `qrcode.react`.

## Support email

The [support email dispatch migration](../supabase/migrations/20261229192224_schedule_support_emails.sql) uses a trigger on the outbox to invoke the [Edge Function](../supabase/functions/send-support-emails/index.ts) through an asynchronous `pg_net` webhook. The request starts after the ticket and outbox row commit. It uses a dedicated bearer secret and contains no ticket data. The worker claims a batch with a two-minute lease and sends one plain-text notification per request through Brevo. The destination comes from server configuration and the request author's address is used as Reply-To. The worker uses the request ID as Brevo's idempotency key. A successful send records acceptance by Brevo. Brevo provides delivery and bounce events.

The [Cron removal migration](../supabase/migrations/20261229214325_remove_support_email_cron.sql) removes periodic checks. If delivery fails, the ticket and outbox row are preserved. An eligible pending notification can be picked up on a later webhook invocation or an operator-triggered run of the worker.

To enable delivery in an environment:

1. Apply the support email migrations and deploy the `send-support-emails` Edge Function using its checked-in configuration.
2. Verify a sender in Brevo and set `BREVO_API_KEY`, `SUPPORT_EMAIL_FROM`, `SUPPORT_EMAIL_TO` and `SUPPORT_EMAIL_WORKER_SECRET` as Edge Function secrets. Use an independently generated high-entropy worker secret.
3. Store the Supabase API URL in Vault as `support_email_project_url` and the matching worker secret as `support_email_worker_secret`. Adding both Vault entries enables webhook dispatch.
4. Submit a test support request, verify that it reaches the configured mailbox and check the reply recipient in the mail interface used by support staff.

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
