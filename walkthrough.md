# Security Summary

**Reviewed Files**: 17
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Authentication Fallback | `src/pages/LoginPage.tsx` | 48 | Unrecognized e-mail logins silently fell back to the `SUPER_ADMIN` demo account. | High | Fixed | Replaced direct user lookup fallback with `apiClient.authenticate(...)`, rejecting unknown accounts with HTTP `401` and an inline error banner. |
| Role Privilege Escalation Guard | `src/store/useAppStore.ts` | 127 | `switchRolePreview` could alter client permissions regardless of active API transport mode, and `AppShell.tsx` rendered the role switcher unconditionally. | High | Fixed | Gated `switchRolePreview` in `useAppStore.ts` (`state.apiMode !== 'demo'`) and hid the role switcher in `AppShell.tsx` outside `demo` mode; kept auth bearer token memory-only (`authToken`). |
| Unvalidated API Endpoint Schemes | `src/services/apiClient.ts` | 132 | Configurable Django / Edge base URLs were accepted without protocol checks, allowing `javascript:` or malformed schemes. | Medium | Fixed | Added `validateSafeApiBaseUrl` (`http:` / `https:` only) in `apiClient.ts`, `isValidHttpUrl` in `useAppStore.ts`, and inline form validation in `SettingsPage`. |
| Multi-Tenant Isolation & RBAC Bypass | `src/services/apiClient.ts` | 535 | `createSale` did not verify branch/register/customer tenant ownership against `organizationId` or enforce `pos.discount` / `pos.price_override` / stock boundaries on branch-local stock. | High | Fixed | Enforced `organizationId` ownership across branch, register, customer, product, refund, stock adjustment, and cash session mutations; restricted discount (`0–50%`) and price override to authorized roles; deferred customer credit commit until payment validation passes. |
| CSV Formula Injection | `src/components/ui/DataTable.tsx` | 137 | Exported CSV cells containing leading `=`, `+`, `-`, `@`, tab, or CR characters could be evaluated as formulas when opened in spreadsheet software. | Medium | Fixed | Added `escapeCsvCell` prefixing formula-trigger characters (`^[=+\-@\t\r]`) with a leading apostrophe `'`. |
| Unauthenticated Non-Demo Reads | `src/services/apiClient.ts` | 284 | Several read/mutation helpers bypassed HTTP transport and returned local demo arrays even when `apiMode` was set to `django` or `edge`. | High | Fixed | Routed all 32 read and write methods through `djangoFetch` when `apiMode !== 'demo'`, injecting `Authorization: Bearer`, `X-Organization-ID`, `X-Branch-ID`, and `Idempotency-Key` headers with a 15-second abort timeout. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Audit | `bun.lock` | `bun audit` checked 313 packages and reported 0 known vulnerabilities. |
| Token Storage | `src/store/useAppStore.ts` | Session `authToken` is stored strictly in memory and cleared on `logout()`, never written to `localStorage`. |
| Financial Arithmetic | `src/utils/money.ts` | All line totals, taxes, discounts, fixed/percentage promotions, and multi-hop FX conversions use `Decimal.js` with strict finite numeric guards. |
| Offline Persistence | `src/services/offlineDb.ts` | Local sales, held carts, and Outbox events are indexed and queried per `organizationId`. |
| Safe Rendering | `src/` | React JSX bindings are used throughout; no `dangerouslySetInnerHTML`, `eval`, or `innerHTML` sinks exist. |

---

## PoC Verification

### 1. Authentication Fallback Bypass on Login

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Credential Verification / Admin Fallback |
| Impact | High |
| Affected File | `src/pages/LoginPage.tsx:48` & `src/services/apiClient.ts:251` |
| Test Scenario | Submit `attacker@evil.example` with arbitrary password on login form or via `apiClient.authenticate`. |

#### How It Was Fixed
Removed the fallback to `DEMO_USERS[0]` (`SUPER_ADMIN`) and routed login submission through `apiClient.authenticate(...)`, which throws an `INVALID_CREDENTIALS` (`401`) error in `demo` mode when no active account matches, and posts to `/auth/token/` in `django` / `edge` modes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `LoginPage.onSubmit` (`src/pages/LoginPage.tsx:48`) calls `apiClient.authenticate(values)`. | Input enters auth handler |
| 2 | In `apiMode === 'demo'`, `apiClient.authenticate` (`src/services/apiClient.ts:269`) searches active users matching normalized e-mail. | No match found |
| 3 | Throws `{ code: 'INVALID_CREDENTIALS', status: 401 }` (`src/services/apiClient.ts:273`). | **Rejected Safely (Verified in `tests/audit.test.ts` Test 5.1)** |

#### Conclusion
**Fix Verified** - Unknown or inactive e-mails no longer authenticate or fall back to an administrator session.

---

### 2. Cross-Tenant Write & Credit Limit State Mutation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Multi-Tenant Isolation & Non-Atomic Credit Mutation |
| Impact | High |
| Affected File | `src/services/apiClient.ts:535-758` |
| Test Scenario | Attempt to submit a sale from `org-caraibe` referencing `br-gonaives` / `cust-sol-01` (`org-solay`), or exceed `cust-03` credit limit (`35,000 HTG`). |

#### How It Was Fixed
Added strict `organizationId` checks on branch, register, customer, product, refund, stock adjustment, and cash session entities, and moved customer `currentBalance` updates past all split-payment and total checks.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-tenant `createSale` arrives at `src/services/apiClient.ts:535-558`. | Branch / register / customer checked against `input.organizationId` |
| 2 | Mismatch triggers `throw { code: 'TENANT_ERROR', status: 403 }`. | Mutation aborted before stock or balance change |
| 3 | Over-limit `CUSTOMER_CREDIT` reaches `src/services/apiClient.ts:726`, throws `CREDIT_LIMIT_EXCEEDED` (`409`) prior to commit at line 756. | **Handled Safely (Verified in `tests/audit.test.ts` Tests 3.3 & 4.4)** |

#### Conclusion
**Fix Verified** - Cross-tenant entity references are blocked with `403`/`404` and rejected credit sales leave customer balances untouched.

---

### 3. API Endpoint URL Scheme Injection & CSV Formula Injection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe URL Scheme & CSV Formula Injection |
| Impact | Medium |
| Affected File | `src/store/useAppStore.ts:85-92`, `src/services/apiClient.ts:132-146`, `src/components/ui/DataTable.tsx:137-141` |
| Test Scenario | Call `setApiConfig({ apiMode: 'django', djangoApiUrl: 'javascript:alert(1)', edgeApiUrl: 'http://localhost:8080/api/v1///' })` and export CSV cells starting with `=SUM(A1:A2)`. |

#### How It Was Fixed
`isValidHttpUrl` and `validateSafeApiBaseUrl` allow only `http:` and `https:` URLs (ignoring unsafe values and stripping trailing slashes), and `escapeCsvCell` prefixes dangerous leading characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unsafe URL `'javascript:alert(1)'` enters `setApiConfig` (`src/store/useAppStore.ts:218`). | `isValidHttpUrl` returns `false` |
| 2 | Store retains previous safe HTTPS URL; `validateSafeApiBaseUrl` (`src/services/apiClient.ts:134`) acts as second defense on fetch. | **Blocked Safely (Verified in `tests/audit.test.ts` Test 5.2)** |
| 3 | CSV cell `'=SUM(A1:A2)'` enters `escapeCsvCell` (`src/components/ui/DataTable.tsx:139`) and outputs `"'=SUM(A1:A2)"`. | Neutralized as plain text |

#### Conclusion
**Fix Verified** - Non-HTTP(S) API endpoints are rejected and exported CSV cells cannot execute spreadsheet formulas.
