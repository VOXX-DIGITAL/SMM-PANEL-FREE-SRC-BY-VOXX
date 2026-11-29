# Proposed VOXX UI Route and Component Mapping

**Phase:** 1 — reference-derived proposal only  
**Status:** Pending Phase 2 repository/feature review and user approval. No VOXX source files or backend behavior were inspected for this mapping.

## Mapping principles

- Use NLOSMM only for general hierarchy and usability patterns: compact header, clear actions, panel/card grouping, searchable lists, form hierarchy, categorized help, and responsive navigation.
- VOXX's existing implementation remains authoritative. Routes below are candidates from the request brief and must be reconciled against actual routes and supported features before any implementation.
- Do not port NLOSMM branding, logo, catalogue, pricing, statistics, claims, testimonials, or proprietary content/assets.
- Preserve existing backend/auth/payment/scheduling/service behavior. Every proposed screen must connect to an existing VOXX capability before it is shown.

## Public route proposals

| Proposed VOXX URL | Reference pattern | Phase 2 check |
|---|---|---|
| `/` | Long public landing page with header, hero, feature/category sections, FAQ preview, and footer. Use accurate VOXX content only. | Existing public content and supported features. |
| `/login` | Reference login form pattern; NLOSMM embeds it at `/#login`. VOXX should have one normal customer/admin login entry. | Existing Supabase sign-in route and redirects. |
| `/register` | Dedicated registration form pattern. | Existing signup fields and Supabase flow. |
| `/forgot-password` | Simple email-based recovery form. | Existing reset request behavior and route. |
| `/reset-password` | Password-update destination after recovery link. | Existing callback/token handling. |
| `/services` | Searchable, filterable catalogue/list. | Existing service catalogue source, filters, identifiers, prices, limits, and availability. |
| `/terms`, `/privacy`, `/contact` | Plain public information pages / support entry point. | Existing pages, links, and contact method. |

The reference's actual paths differ (for example `/signup`, `/resetpassword`, and `/#login`). The table follows proposed VOXX URLs, not an instruction to copy NLOSMM URL conventions.

## Customer route proposals

| Proposed VOXX URL | UI relationship | Phase 2 check |
|---|---|---|
| `/dashboard` | Overview cards and recent activity within the authenticated app shell. | Existing dashboard data and API calls. |
| `/new-order` | Responsive form using the live service catalogue and existing validation. | Existing order flow and supported inputs. |
| `/orders`, `/orders/:id` | Searchable order list and individual order details. | Existing history, detail API, progress events/graph. |
| `/drip-feed` | Existing authorized scheduling interface. | Smart Adaptive Drip Engine endpoints, limits, worker behavior, and eligibility. |
| `/add-funds` | Existing wallet top-up presentation. | Configured payment method(s), payment verification, and currency. |
| `/transactions` | Wallet transaction history. | Existing transaction records and access control. |
| `/tickets`, `/tickets/:id` | Support list and conversation/detail. | Existing ticket feature and backend. |
| `/account` | Profile and settings form. | Existing account fields and supported updates. |
| `/api` | API access/docs only if VOXX supports it. | Existing API feature and credential handling. |
| `/reseller` | Reseller area only if the VOXX repository implements it. | Existing reseller functionality. |

## Administrator route proposals

Candidate routes from the request brief: `/admin`, `/admin/orders`, `/admin/orders/:id`, `/admin/services`, `/admin/providers`, `/admin/users`, `/admin/payments`, `/admin/transactions`, `/admin/tickets`, `/admin/settings`, and `/admin/scheduler`.

These must be reconciled with existing administrator pages and server-side authorization. Customers and administrators use the same normal login. Admin navigation appears only after the existing trusted permission check succeeds; no public admin login entry or frontend-only privilege check is proposed. Protected data and operations must remain server-authorized.

## Component relationships

```mermaid
flowchart TD
  Public[Public shell: header, page content, footer] --> Landing[Landing sections]
  Public --> Auth[Auth forms: login, register, recovery]
  Public --> Catalogue[Service catalogue]
  Auth --> Session[Existing Supabase session]
  Session --> Customer[Protected customer shell]
  Session --> AdminCheck[Existing trusted admin permission check]
  AdminCheck --> Admin[Admin navigation and protected admin pages]
  Customer --> Shared[Shared controls: fields, buttons, cards, tables, status, notices]
  Admin --> Shared
  Customer --> Existing[Existing VOXX APIs and services]
  Admin --> Existing
```

### Reusable presentation components to validate against the current code

- Public header/footer and responsive navigation.
- Auth form layout, labeled inputs, password visibility, validation, loading, and error states.
- Customer/admin application shell with route-aware navigation and mobile sidebar behavior.
- Buttons, inputs, selects, cards, tables, modals, status indicators, notifications, loading/empty/error states, and charts.

This is a proposed grouping, not a claim that each component or feature exists in VOXX. Reuse existing compatible code when Phase 2 identifies it.

## Phase 2 review checklist

1. Inspect branch and uncommitted work; identify the current framework and router.
2. Map actual public/auth/customer/admin routes and existing components.
3. Trace Supabase auth, role checks, and protected API authorization.
4. Trace service catalogue, order submission/history, progress data, and Smart Drip interfaces.
5. Trace wallet/payment, support, API, and reseller features only where implemented.
6. Inspect Vercel routing/configuration without replacing existing API rewrites.
7. Mark unsupported proposals out of scope and update this mapping before implementation.
