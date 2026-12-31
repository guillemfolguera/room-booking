# Room Booking

A meeting room booking app with its own Supabase project. The calendar lets users view availability and create, edit, move or archive bookings.

## Local development

Use Node.js 24 and run `npm ci` to install the versions in `package-lock.json`. Copy [`.env.example`](.env.example) to `.env` if you do not already have one. The web app uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The latter takes the public publishable key for this repository's Supabase project. `SUPABASE_ROOM_BOOKING_MCP_TOKEN` is a separate local credential for Codex.

- `npm run dev` starts the Vite development server.
- `npm run typecheck` checks the TypeScript project.
- `npm run lint` runs ESLint.
- `npm run build` checks types and writes the production build to `dist/`.

Open the calendar at `/calendar/<token>` with a company booking token. The calendar reads the office schedule and reservations through Supabase RPCs. Administrators use `/#/login`, `/#/register`, `/#/admin` (office and room settings) and `/#/account` (company and account details). Registration leads to `/#/register/thanks` while the email address awaits confirmation. A successful confirmation opens the admin panel and starts setup for a new company.

## Administrator authentication

Use Supabase email and password authentication. For each environment configure the corresponding Supabase Auth site URL, redirect destinations (the app root and `/reset-password`) and the [Brevo Auth email hook](docs/ARCHITECTURE.md#auth-email). Verify signup, account email changes and recovery with a test mailbox before rollout. Links and QR codes use the host where the admin page is open. Generate them on the deployed host before distributing them.

## Project documentation

- [Agent instructions](AGENTS.md)
- [Product](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Data](docs/DATA.md)

Run `npm run build` and `npm run test:admin` with Chrome installed to test the mobile admin flow with simulated Auth and database responses.

## Realtime regression test

The suite also races creates, edits and cancellations against the database. Leave the 10:00, 16:15 and 17:15 slots free in the first test calendar.

Run `npm run build` and then `npm run test:realtime` with Chrome installed. Supply `TEST_CALENDAR_A` and `TEST_CALENDAR_B` as environment variables containing the booking tokens of two disposable test companies. Set company A to English and company B to Spanish. Both need an active room named **Test room**, open every day from 09:15 to 17:30 in Europe/Madrid. The test creates and archives bookings in the first calendar, checks updates between independent browser sessions and verifies that the second company receives no events.
