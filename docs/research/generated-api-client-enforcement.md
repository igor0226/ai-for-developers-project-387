# Enforcing the generated API client

Research snapshot: 2026-12-13. The proposal and current implementation status are recorded below.

## Finding

The API contract pipeline is already generated end to end: `api/main.tsp` is emitted as OpenAPI 3.1 by TypeSpec (`api/tspconfig.yaml`), then `@hey-api/openapi-ts` generates the TypeScript SDK under `frontend/src/generated/api/` (`api/openapi-ts.config.ts`). The root `api:verify` script regenerates and checks those outputs. Pinned versions: Oxlint `1.97.0`, `@hey-api/openapi-ts` `0.99.0`, TypeSpec compiler `1.18.1`, TypeSpec HTTP/OpenAPI emitter `1.18.0`, and API-package TypeScript `6.0.3` (frontend TypeScript is `7.0.2`).

There are two production UI bypasses: `availabilityApi.ts` uses raw `fetch` for GET/PUT, and `MeetingTypesPage.tsx` uses raw `fetch` for GET/POST/PATCH. Guest API and owner-bookings API wrappers already call generated operation functions. The current Oxlint config ignores generated files, which is appropriate for the generated client's internal Fetch transport.

Oxlint's built-in `eslint/no-restricted-globals` can ban bare global `fetch` and, with `checkGlobalObject: true`, static or string-literal computed `window.fetch`, `self.fetch`, and `globalThis.fetch`. It is a useful low-friction guard, but **no built-in rule enforces the full semantic policy “all calls to our API must use generated operation functions.”** It does not cover every transport or arbitrary aliases. A comprehensive boundary needs an architectural restriction and/or a custom rule.

## Call-site inventory

| File | Current behavior | Classification |
|---|---|---|
| `frontend/src/features/availability/availabilityApi.ts` | `fetch("/api/v1/owner/availability")` for GET and PUT | **Production bypass**; wrapper currently imports generated types only. |
| `frontend/src/features/meeting-types/MeetingTypesPage.tsx` | `fetch` for GET `/api/v1/owner/meeting-types`, POST that collection, and PATCH `/api/v1/owner/meeting-types/{id}` | **Production bypass**; requests and response parsing live in the component. |
| `frontend/src/features/guest/guestApi.ts` | Calls generated `listGuestMeetingTypes`, `getGuestAvailability`, and `createGuestBooking` | Already uses the generated SDK. |
| `frontend/src/features/owner-bookings/ownerBookingsApi.ts` | Calls generated `listUpcomingOwnerBookings` | Already uses the generated SDK. |
| `frontend/src/features/guest/GuestCalendarPage.tsx`, `frontend/src/features/owner-bookings/OwnerBookingsPage.tsx`, `frontend/src/features/availability/OwnerAvailabilityPage.tsx` | Call the corresponding feature API wrappers | No direct network call in the page; the wrappers above own the requests. |
| `frontend/src/generated/api/client.gen.ts`, `frontend/src/generated/api/core/serverSentEvents.gen.ts` | Generated transport invokes `_fetch(request)`; generated SDK operation functions describe `/api/v1` routes | **Allowed generated internals**. `src/generated/**` is ignored by Oxlint; do not edit by hand. |
| `frontend/src/features/availability/OwnerAvailabilityPage.test.tsx`, `frontend/src/features/meeting-types/MeetingTypesPage.test.tsx`, `frontend/src/features/guest/GuestCalendarPage.test.tsx`, `frontend/src/features/owner-bookings/OwnerBookingsPage.test.tsx`, `frontend/src/App.test.tsx` | Stub/mock the global `fetch` or assert URLs; they do not represent production request implementations | Unit-test-only references. A global-fetch rule will need a test override or adjusted mocks. `GuestCalendarPage.test.tsx` has pre-existing user changes; preserve them. |
| `e2e/booking.spec.ts` | Uses Playwright `page.request.post/get` directly for a competing booking and an owner-bookings assertion; also observes an app response with `waitForResponse` | Deliberate E2E setup/assertion traffic, not frontend runtime. The E2E file is outside `frontend/` and the `frontend lint` script's scope. |

No other frontend production network call sites were found. The `/api/v1` strings in generated `types.gen.ts` and `sdk.gen.ts` are generated contract/client output, not handwritten bypasses.

## Enforcement options, ranked

1. **Native global restriction — simplest and least brittle for current bypasses.** Enable `no-restricted-globals` (alias of `eslint/no-restricted-globals`) with `fetch` and `checkGlobalObject: true`. Oxlint `1.97.0` supports the object-form option; its tagged rule source confirms the default global-object names and literal member-access handling. Example:

   ```ts
   rules: {
     "no-restricted-globals": [
       "error",
       {
         globals: [{ name: "fetch", message: "Use the generated API client." }],
         checkGlobalObject: true,
       },
     ],
   }
   ```

   Apply an override such as `files: ["src/**/*.test.{ts,tsx}"]` with this rule `"off"` because current tests use `fetch` as a mock target. The generated tree is already ignored. This catches direct global `fetch`, including `window.fetch`, `self.fetch`, and `globalThis.fetch` (including literal `["fetch"]`); it does **not** prevent `XMLHttpRequest`, other HTTP libraries, `Reflect.get`, destructuring the property from a global object, computed non-literal properties, lint disables, or calls through an allowed custom transport. It also does not establish that a call uses a generated operation rather than a hand-built request through another transport.

2. **API module boundary plus native restrictions — recommended durable shape.** Move handwritten request code out of components and into feature API modules that call generated SDK operation functions. Ban imports of the generated low-level client internals (for example `@/generated/api/client/**`) from ordinary app modules with `no-restricted-imports`, exempting only the designated API module(s) using an Oxlint `overrides` entry. Keep generated SDK operation imports permitted. Retain the global-fetch restriction above. `no-restricted-imports` supports path/pattern restrictions and static imports plus literal dynamic `import()`; computed imports and non-import transport APIs remain escape hatches. This keeps components from constructing requests and avoids exposing the low-level transport, but should be backed by review/CI checks.

3. **Custom Oxlint JS rule/plugin — strongest static policy, most upkeep.** A custom AST rule can reject direct network APIs and/or handwritten `/api/v1` route literals outside approved API modules, while exempting tests/E2E/generated files. Oxlint supports custom JS plugins and AST selectors, but documents that this integration is **alpha**; its plugin API does not support rules requiring TypeScript type information. A rule still needs deliberate coverage for aliases, reflective access, imports, and future transports, so it is not a semantic proof that every runtime request maps to an SDK operation.

The existing `frontend/oxlint.config.ts` **does** use Oxlint's JS plugin integration: `jsPlugins: ["eslint-plugin-react-you-might-not-need-an-effect"]` at line 19, with plugin rules in the TSX override. This confirms integration is configured, not that a custom enforcement rule already exists.

## Recommended approach and migration

Start with option 1, then adopt option 2 as handwritten API coverage grows. Migrate the two bypasses to generated operations (`getOwnerAvailability` / `replaceOwnerAvailability`, and `listOwnerMeetingTypes` / `createOwnerMeetingType` / `updateOwnerMeetingType`) and move Meeting Types request/error handling into its API module. Preserve current UI behavior and E2E direct setup/assertion requests. Do not edit generated files; regenerate from `api/main.tsp`.

Add an `AGENTS.md` instruction: application code must call the generated SDK operation functions for this API, normally through feature API modules; do not construct `/api/v1` requests or use raw transport in components; generated client transport is the sole low-level exception; tests/E2E may use mocked or direct requests only for their test purpose; contract changes start in TypeSpec and regenerate outputs.

## Implementation status

The working tree now applies the recommended built-in boundary:

- `AGENTS.md` documents that production calls use generated operations via feature API modules.
- `frontend/src/lib/apiClient.ts` is the only handwritten module allowed to import the generated low-level transport.
- Oxlint forbids `fetch`/`XMLHttpRequest` (including global-object access) and imports from the generated low-level client elsewhere. Test files override the global restriction so they can mock HTTP behavior.
- The availability and meeting-type APIs now call generated operations; guest and owner-bookings wrappers share the central client.

Oxlint 1.97.0 did not register `eslint/no-restricted-syntax`, so the proposed route-string selector could not be enabled with the pinned rule set. Current rules enforce the transports and import boundary, but do not statically reject every possible hard-coded route through an arbitrary future HTTP library. A custom plugin would be needed for that stronger guarantee; it is deferred because the JS-plugin API is alpha.

## Checks and primary sources

- During implementation, Oxlint reported the existing raw `fetch` and low-level generated-client imports; after migration, `mise run lint` and `mise run check` passed. Test-file overrides still allow request mocks.
- A persistent fixture that proves the lint rules themselves remain enabled is not included. Add one if protecting against accidental removal of lint configuration is needed. The current built-in rules do not reject route literals used with an arbitrary future transport.
- Confirm generated operation coverage and no handwritten production network calls after migration. Run `mise run check`; it includes `api:verify`, frontend lint/format/typecheck/tests, smoke tests, and Playwright E2E. For documentation-only edits, repository guidance calls for `git diff --check`.
- Repository references: `AGENTS.md`; `api/main.tsp`; `api/tspconfig.yaml`; `api/openapi-ts.config.ts`; root `package.json`; `frontend/package.json`; `frontend/oxlint.config.ts`; `mise.toml`; `mise-tasks/check`.
- Oxlint rule docs: [no-restricted-globals](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-globals), [no-restricted-imports](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-imports), [configuration and overrides](https://oxc.rs/docs/guide/usage/linter/config), [JS plugins](https://oxc.rs/docs/guide/usage/linter/js-plugins), [writing JS plugins](https://oxc.rs/docs/guide/usage/linter/writing-js-plugins). The [`oxlint_v1.97.0` rule source](https://github.com/oxc-project/oxc/blob/oxlint_v1.97.0/crates/oxc_linter/src/rules/eslint/no_restricted_globals.rs) documents/test-covers the exact global-object option and access forms.
- Official generation docs: [TypeSpec OpenAPI 3 emitter](https://typespec.io/docs/emitters/openapi3/openapi/), [TypeSpec emitter usage](https://typespec.io/docs/emitters/openapi3/reference/emitter), [Hey API getting started](https://heyapi.dev/docs/openapi/typescript/get-started), [Hey API generated output](https://heyapi.dev/docs/openapi/typescript/output), [Hey API Fetch client](https://heyapi.dev/docs/openapi/typescript/clients/fetch), and [Hey API SDK plugin](https://heyapi.dev/docs/openapi/typescript/plugins/sdk). Hey API documents the generated SDK as typed operation functions over its client and describes the client as Fetch-based; it also cautions against modifying generated output.
