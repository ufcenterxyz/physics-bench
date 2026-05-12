# Security Policy

## Supported versions

Physics Bench is a small, single-version project — only the latest commit on
`main` receives security fixes.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Instead, use one of these private channels:

1. GitHub's private security advisories:
   <https://github.com/ufcenterxyz/physics-bench/security/advisories/new>
2. Email the maintainer at the address on
   <https://github.com/ufcenterxyz>.

Please include:

- A description of the issue and its impact
- Steps to reproduce (or a proof-of-concept)
- Affected files / endpoints / commit hash
- Any suggested mitigation

You should get an acknowledgement within a few days. We'll work with you on
a fix and coordinate disclosure timing.

## Scope and threat model

A few things worth knowing about how this app handles secrets and code:

- **OpenRouter API keys** are stored in the browser's `localStorage` and
  forwarded as `Bearer` tokens on simulator-generation requests. They are
  **never** persisted on the server. If you find a way for a key to leak
  server-side, into logs, or to another origin, that's in scope.
- **Generated simulator code is executed in a Web Worker** with
  `OffscreenCanvas`. The worker has no access to the main page's DOM,
  cookies, or `localStorage`. If you find a sandbox escape, that's in scope.
- **No authentication / no multi-tenant data** — this is a single-user local
  / self-hosted app. Auth bypass is out of scope because there is no auth.
- **Dependency CVEs** — please report upstream if the fix belongs there; we
  appreciate a heads-up either way.
