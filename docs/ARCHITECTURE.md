# Architecture

The frontend uses React, TypeScript, Vite and Tailwind CSS. Supabase project `dvyjfifecrxexdqleudj` provides PostgreSQL, Auth and Storage. Codex uses a separate project-scoped MCP credential.

## Administrator access

Supabase Auth handles email and password registration and bcrypt password hashing. After authentication, the administrator creates a client record with the office settings. The database assigns the signed-in user as owner. Each owner can manage one company. Logos are publicly readable PNG, JPEG or WebP objects in the `company-logos` bucket. Uploads use a path beginning with the client UUID and a slash.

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
