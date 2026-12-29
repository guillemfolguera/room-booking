# Data

The [language catalog](../supabase/migrations/20261226200146_language_catalog.sql) stores language codes, native names and status. Anonymous and authenticated clients can read active catalog entries for registration and settings. Only privileged database roles can maintain the catalog.

The [initial migration](../supabase/migrations/20261226191715_room_booking.sql) defines three tables. Each has a UUID primary key, active or archived status, and creation and update timestamps.

- `clients` associates one Supabase Auth user with one company. It stores the company name, logo path, opening and closing times, distinct ISO weekdays (Monday = 1), time zone, language and unique booking token. Only the company administrator can set `clients.language_code` (defaults to `en`, references `languages.code`) through the app API. PostgreSQL generates the token from 32 random bytes when the company is created.
- `rooms` stores a client ID, display name, positive capacity and sort position. Active names are unique within each company, ignoring case and surrounding spaces. Positions are unique across all rooms in a company.
- `bookings` stores client and room IDs, a required booker name, optional meeting name and timestamps with time zone. The room must belong to the same client. The database checks active reservations against local office hours and weekdays. Active reservations for the same room cannot overlap. Adjacent reservations are allowed.

## Access and archiving

The [support migration](../supabase/migrations/20261229121511_support_requests.sql) stores a UUID, client ID, subject, message and creation timestamp. Administrators can only insert requests for their own active company. The current administrator email can be resolved through clients.auth_user_id and auth.users. Follow-up happens outside the app.

The [support email migration](../supabase/migrations/20261229190841_support_email_outbox.sql) queues each new request in the same transaction and captures the administrator's email at submission time. It is deployed to the configured project. Requests already stored before the migration are excluded. Only the service role can claim or finish email deliveries through the worker RPCs. The queue retains the last error, attempt count, acceptance timestamp and provider message ID when available. Jobs with five attempts and no acceptance timestamp need operator review after their lease expires.

The [shared email migration](../supabase/migrations/20261229235500_shared_support_email.sql) queues one delivery per new ticket using the request UUID as delivery ID. The row captures the company language and requester address. Confirmed addresses receive a shared receipt with support in BCC. Otherwise the worker sends an internal notice only. Earlier internal and receipt rows retain their original routing for retries. Acceptance is tracked per send, not per recipient.

Supabase Auth enforces email uniqueness for email and password accounts. The unique constraint on `clients.auth_user_id` limits each account to one company. Company names may repeat. Use `clients.id` to identify a company.

The [booking version migration](../supabase/migrations/20261226194302_booking_versions.sql) requires the original `updated_at` timestamp for edits, moves and cancellations. Pass its exact string to the RPC as `p_expected_updated_at` to preserve microseconds. The database checks it in the update itself and advances it on every write. A stale request returns HTTP 409 (`PT409`). Reload the calendar before trying again. Direct booking updates are restricted to keep this check mandatory for app users.

Admins see their own company through row-level security. Guests call the booking functions with the company token. Anyone holding the link can edit or archive any visible booking for that company. Anonymous users can read the active language catalog but have no direct access to clients, rooms or bookings.

Archiving a booking releases its time slot. Archiving a room hides it and its bookings from the shared calendar. The records retain their status and become visible again when the room is restored if they are still active. Archiving the company disables its booking link.

The [room ordering migration](../supabase/migrations/20261226201801_swap_room_positions.sql) swaps two active rooms in one transaction using the administrator's permissions. Archived rooms retain their positions. New rooms follow the highest existing position.

The [office save migration](../supabase/migrations/20261226221135_save_office.sql) saves the office schedule and pending room changes in one transaction. It checks revision timestamps and uses the signed-in administrator's permissions. Confirming a room deletion submits only the saved schedule and the target room with archived status through the same RPC.

The [calendar setup migration](../supabase/migrations/20261227190607_calendar_setup.sql) allows a blank schedule on new companies. The [partial office hours migration](../supabase/migrations/20261228221745_partial_office_hours.sql) allows each schedule field to be saved or cleared independently. The database validates any supplied time zone and weekdays, and closing must follow opening when both hours are set. The guest RPCs require a complete schedule and an active room. The office save function serializes changes per company and rejects archiving the last active room.

## Support delivery status

The [delivery status migration](../supabase/migrations/20261230001000_support_delivery_status.sql) stores the latest Brevo event per delivery ID and recipient role (customer or support) in `private.support_email_delivery_status`. Join on `support_email_outbox.delivery_id` to find the ticket. The service role records the status, provider event time and optional error reason. Older and duplicate events are ignored. At equal timestamps, permanent failures take precedence over delivery, then temporary failures. A missing row means no matching event has been recorded. The outbox acceptance timestamp is independent of delivery.

## Live updates

The [Realtime migration](../supabase/migrations/20261226193527_calendar_realtime.sql) assigns a random private channel to each company. The channel changes when the booking token or company status changes. Guests can receive change signals on an active channel. Only the database publishes these signals.
