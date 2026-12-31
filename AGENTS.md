# Agent instructions

## Project context

`room-booking` is a meeting room booking app with its own Git repository and Supabase project. Use the owner's requests to determine the scope of each change.

## Where to find context

- [README.md](README.md) for the project overview and local setup.
- [Product](docs/PRODUCT.md) for the app's purpose and existing booking workflow.
- [Architecture](docs/ARCHITECTURE.md) for the current stack, integration and deployment configuration.
- Review the [production deployment checklist](docs/ARCHITECTURE.md#production-deployment-checklist) before launch and when changing the public domain.
- [Data](docs/DATA.md) for the database model, migrations and access policies.

Read the documents relevant to the task. Record confirmed decisions and observed behavior. When changing a documented behavior, update the relevant document.

## Working agreements

- Communicate with the owner in Catalan. Write code, identifiers and technical documentation in English. Use shared translation keys for all website and app copy, including accessible labels, errors and confirmations. Update each locale in `src/i18n/locales` when adding keys.
- When adding a language, include every automated email template. When adding an email, cover all supported languages. Follow the [email localization rules](docs/ARCHITECTURE.md#email-localization) and verify full English fallback.
- Use the Supabase project configured for this repository when verifying integrations.
- Keep local credentials in the ignored `.env`. Use empty values for keys and tokens in `.env.example`. The personal access token for MCP must stay out of frontend variables and bundles.
- Keep database migrations in the repository. Treat remote migration and deployment as separate tasks from local edits.
- Preserve unrelated changes and run the checks relevant to the work. Report the checks that ran and any blockers.


- Preserve instant updates between independent calendar sessions. When changing booking synchronization, run the Realtime regression test with disposable calendars and verify cross-company isolation.
