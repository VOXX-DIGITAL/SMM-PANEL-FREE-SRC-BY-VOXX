# REA Reference Analysis: NLOSMM Public UI

**Captured:** 2026-11-30 (Asia/Kolkata)  
**Reference:** [NLOSMM](https://www.nlosmm.com/) — the reference redirected to the canonical `https://nlosmm.com/` origin during the capture.  
**Method:** REA browser scenario capture using Chromium 158.0.8127.37. No sign-in, form submission, or private dashboard access was performed. Captures used an empty browser profile and were read-only. Desktop viewport: 1365 × 900; mobile viewport: 390 × 844. Landing, signup, reset, services, and FAQ capture steps completed.

## Observed structure and visual patterns

### Shared public shell

- A narrow status strip sits above the header on desktop. It carries compact operational or service metadata.
- The header is sticky, uses a translucent dark surface with blur, and has a thin bottom border. The brand sits at left, public links follow, and theme/sign-in/register actions align at right.
- The page uses a centered content width (the captured hero wrapper is 1240 px maximum) with generous side padding, section labels, compact uppercase metadata, and a clear heading hierarchy.
- The footer repeats account/support calls to action, then groups public, support, order, platform, and catalogue links.

### Landing page hierarchy

1. Brand header and hero with a large headline, short supporting text, and primary links.
2. Compact fact cards and a getting-started/tutorial callout.
3. An inline sign-in panel on the home page, followed by short feature cards.
4. Numbered sections for free tools, platform categories, popular services, a service-lab feature, and a reseller promotion.
5. FAQ preview, benefits/feature sections, platform and region categories, closing call to action, and footer.

This is a long, content-rich landing page. For VOXX, retain only sections that map to real VOXX features. Do not reuse the reference's claims, metrics, testimonials, service catalogue, or reseller/payment claims.

### Authentication pages

- The login form is embedded on the landing page and linked by `/#login`. It has username/email and password fields, a show-password control, a remember-me checkbox, a forgot-password link, submit action, and signup link.
- Signup is a dedicated `/signup` page. Its content pairs a short benefit list with a registration form containing username, email, password, confirmation, a terms checkbox, and a create-account action.
- Password reset is `/resetpassword`, with an email-or-username field, reset-link action, and sign-in return link.
- NLOSMM exposes these as reference patterns only. VOXX should use its existing Supabase flow and VOXX-specific fields/validation.

### Services and FAQ pages

- `/services` is a searchable catalogue view. Each visible service row/card groups a platform/category, service name and details, price, service ID, quantity limits, refill indicator, and an Order link. These are reference-site records and must never be copied into VOXX.
- `/faq` has a page intro, support call to action, search field, categorized expandable questions, category filters, and another support call to action.

### Typography, colour, controls, and assets

- The default captured page theme is dark. The DOM exposes a dark navy page tone (`#0f1620`) and near-black UI details (`#0f1318`). The reference SVG mark uses bright green (`#1ed47e`) with a darker green (`#14a862`). These are observations of NLOSMM only, not VOXX brand recommendations.
- The landing hero heading is large and tightly tracked (captured inline style: 72 px, line-height 0.99, letter-spacing -2.8 px at desktop). Small section labels and status metadata use uppercase/monospace styling. JetBrains Mono is loaded as a web font; Font Awesome 6.5.2 and inline SVGs supply icons.
- Borders are subtle against dark surfaces. Captured cards and buttons use compact rounded corners, commonly around 9–14 px. The header is translucent/sticky; cards use contained panel backgrounds. Controls include filled primary actions, outlined secondary actions, and compact icon buttons.
- The public DOM references external CSS, Font Awesome, Google Fonts, and NLOSMM-specific logo/favicons. Usage rights for the reference's logos, icons, illustrations, fonts, and other assets were not established. Do not reuse NLOSMM-branded assets or copy its source/content. Use VOXX-owned assets and compatible licensed resources.

### Responsive and motion observations

- At 390 × 844, the accessible header exposed the logo, theme control, Sign In, and Register; the desktop Services/API/FAQ/Blog links were not exposed in that mobile tree. No separate menu button appeared in the captured accessibility tree. Verify any navigation treatment visually during implementation rather than assuming a specific hamburger behavior.
- The inspected DOM includes responsive hide classes and grid classes, but the exact CSS breakpoints were not extracted. No breakpoint values are asserted here.
- The landing page contains decorative motion classes (for example, rotating/pulsing rings). The browser capture requested reduced motion; animation timing and transitions were not evaluated.

## Public routes observed

| URL | Observation |
|---|---|
| `/` | Landing page; embedded login form and section hierarchy inspected. |
| `/#login` | Header and form link target observed; the anchor was not separately navigated. |
| `/signup` | Registration page inspected. |
| `/resetpassword` | Password reset page inspected. |
| `/services` | Searchable service catalogue page inspected. |
| `/faq` | Searchable, categorized FAQ page inspected. |
| `/signin` | Footer link target observed, but the route itself was not opened. |
| `/api`, `/blog`, `/terms`, `/tickets`, `/tutorials` | Public navigation/footer destinations observed; page bodies were not inspected. |

## REA evidence and limitations

- Landing, desktop: `ev_ee4670a8e6ad7a23afe53d472267fd1d91e66692042f3f9b4275c45bf0d0bfd6`
- Signup, reset, services, FAQ: `ev_abf7ce5d75f1ca4ac35824c11c8e06964c3be9805fa123339f426199884a633e`
- Mobile landing: `ev_dceb687ecf6f39f9c8eb32c3efcb1441eb35d0a74a325ca51be3800b2029f53b`

These are controlled public-page observations, not proof of current backend behavior or an exhaustive source extraction. No private dashboards were accessed. Exact computed styles, source stylesheet contents, precise responsive breakpoints, transition behavior, and asset licensing remain unverified. Page marketing claims are recorded only as page structure context; they are not validated facts and should not be reused for VOXX.
