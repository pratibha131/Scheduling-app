# Enterprise Scheduler

An enterprise meeting scheduler for Microsoft 365. It supports delegated Microsoft Entra ID sign-in, Teams-enabled Outlook events, participant availability checks, recurring Tuesday-only team meetings, calculated individual-meeting slots, audit logs, reminders, and webhook-driven calendar reconciliation.

## Quick start

1. Copy `.env.example` to `.env` and provide Entra ID, Graph, database, Redis, and session settings.
2. Start PostgreSQL and Redis: `docker compose up -d postgres redis`.
3. Install packages: `corepack enable && pnpm install`.
4. Create the schema: `pnpm --filter api prisma migrate dev --name init`.
5. Run locally: `pnpm dev`.

The web app is at `http://localhost:3000`; the API and Swagger UI are at `http://localhost:4000/api/docs`.

## Microsoft Entra app registration

Create a **single-tenant Web** registration, add `http://localhost:4000/api/auth/microsoft/callback` as a redirect URI, issue a client secret, and grant delegated admin consent for the scopes in `.env.example`. Graph's `OnlineMeetings.ReadWrite` permission alone does not create calendar invitations; the API creates an Outlook event with `isOnlineMeeting=true`, which lets Exchange provision the Teams join URL while sending a normal Outlook invitation.

For dependable attendee-response synchronization, configure a public HTTPS endpoint for `POST /api/webhooks/graph/calendar`, then create Graph change-notification subscriptions (or run the supplied delta-reconciliation job). In production, store secrets in Key Vault, use HTTPS-only cookies, and configure a durable Redis instance.

## Important platform constraints

- Microsoft Graph does not generally expose a Teams meeting passcode for meetings created through the Outlook event API. This implementation stores the Graph event ID, online meeting ID when returned, and join URL.
- Free/busy details are limited by the consented calendar permissions and tenant sharing policy. The application treats unavailable/unknown status conservatively and requires an explicit organizer override only where configured.
- “Instant” synchronization is implemented with Graph webhooks plus a retryable queue; third-party calendar changes cannot be pushed by this application without Graph delivering the notification.

## Workspace layout

- `apps/api` — NestJS API, Prisma schema, Entra OAuth, Graph integration, queues, and OpenAPI.
- `apps/web` — Next.js App Router dashboard with Fluent-inspired responsive UI.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Runs API and web in parallel |
| `pnpm build` | Builds both apps |
| `pnpm test` | Runs API unit tests |
| `pnpm lint` | Typechecks the workspace |

