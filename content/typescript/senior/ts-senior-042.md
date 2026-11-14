---
id: ts-senior-042
title: Sign-in portal return step
headline: A suffix test on the hostname trusts any domain that merely ends in the company's name
lang: typescript
level: senior
kind: bug
topic: security
tags: [open-redirect, hostname-suffix, sso-ticket, url-validation]
smells: []
refactorings: []
bug_class: open-redirect
domain: auth-sessions
context: Runs on the single sign-on portal at https://login.example.com. When a user has signed in, or already had a portal session, the portal sends them back to the company app they came from with a one-time ticket, which that app exchanges for its own session.
est_minutes: 7
path: security-reviewer
notice_first: L20-21
questions_in_order: true
---

## Code

```typescript
import { issueTicket } from './tickets';

const COMPANY_DOMAIN = 'example.com';
const FALLBACK_URL = 'https://app.example.com/';
const MAX_URL_LENGTH = 2048;

function returnTarget(raw: string | undefined): URL {
  const fallback = new URL(FALLBACK_URL);
  if (!raw || raw.length > MAX_URL_LENGTH) return fallback;

  let url: URL;
  try {
    url = new URL(raw, FALLBACK_URL);
  } catch {
    return fallback;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return fallback;
  }
  const host = url.hostname;
  return host === COMPANY_DOMAIN || host.endsWith(COMPANY_DOMAIN) ? url : fallback;
}

export async function returnToApp(userId: string, returnTo: string | undefined): Promise<string> {
  const target = returnTarget(returnTo);
  const ticket = await issueTicket(userId);
  target.searchParams.set('ticket', ticket);
  return target.href;
}
```

## Questions

### Q1 multi
Select every `returnTo` for which `returnToApp` sends the user, with a ticket, somewhere other than `https://app.example.com/`.
- [x] `https://billing.example.com/invoices`
  why: A company subdomain over HTTPS on the default port passes every check, as intended.
- [x] `https://evilexample.com/welcome`
  why: Its hostname ends in the eleven characters `example.com`, which is all the host test asks.
- [ ] `https://example.com.attacker.net/`
  why: The company name is in the host, but at the front, and the host test only looks at the end.
- [ ] `//attacker.net/login`
  why: A scheme-relative URL looks as if it slips past checks on the start of the string; here it is parsed to a host first.
- [ ] `http://docs.example.com/`
  why: The host is the company's, so it looks allowed, but anything that is not HTTPS is refused.
> `new URL` resolves every input against the fallback first, so `//attacker.net/login` becomes `https://attacker.net/login` and its host is checked like any other. `example.com.attacker.net` does not end in `example.com`. `http:` fails the protocol test. The two that pass are the real subdomain and `evilexample.com`, a different registrable domain that anyone can buy and whose name happens to end in the same eleven characters.

### Q2 line
Which line decides which hosts count as the company's?
answer: 21
> Lines 13 and 17 make sure there is a well-formed HTTPS URL with no port or credentials, which is all correct. Line 21 decides trust, and `endsWith(COMPANY_DOMAIN)` compares characters, not DNS labels.

### Q3 short
The owner of `evilexample.com` sends a link to the portal to someone who already has a portal session. What does the owner end up with?
answer: The portal skips the sign-in, issues a ticket for the victim and redirects to the attacker's site with it in the query string. The attacker exchanges it at a real company app, which signs them in as the victim.
point: The victim sees nothing: an existing portal session means no prompt.
point: The victim's one-time ticket arrives on the attacker's server.
point: Redeeming it at a real company app gives the attacker the victim's session there.
> This is worse than a redirect to a phishing page. The ticket is a bearer credential that is not tied to the app it was issued for, so whoever holds it first can use it anywhere that redeems tickets.

## Review

- L21 | security | `endsWith('example.com')` matches characters, so `evilexample.com`, `myexample.com` and any other registrable domain whose name ends that way is trusted, and receives a live ticket for the user. Require a label boundary, `host === COMPANY_DOMAIN || host.endsWith('.' + COMPANY_DOMAIN)`, or better, compare against an explicit set of app hosts.
- L26 | design | The ticket is not bound to the app it was issued for, so a ticket that leaks to one host can be redeemed at any other. Pass `target.origin` to `issueTicket` and have the redeeming app check it, so a future leak of this kind is contained to the host that received it.
- L13 | praise | Resolving every input with `new URL` against the fallback means relative paths, `//host` and backslash tricks are all reduced to one parsed host before any check runs, instead of being matched as strings.
- L17 | praise | Refusing `http:`, explicit ports and embedded credentials closes the usual ways to smuggle a different destination past a host check.
- L3 | question | Every subdomain of `example.com` is trusted even after the fix. Do any of them serve user uploads, or point at a third-party host through a CNAME that could lapse? A short allowlist of the apps that redeem tickets would leave those out.

## Write-up

### What to notice
In a function that decides where a credential may go, find the one comparison that grants trust and read it as an attacker would. Here lines 8 to 19 normalise and reject, and they are careful: the input is parsed rather than matched as text, the protocol must be HTTPS and ports and credentials are refused. That care is what makes line 21 easy to wave through.

Line 21 asks whether the hostname ends in `example.com`. Hostnames are not strings to the DNS; they are labels separated by dots, and a domain is the company's only if `example.com` is a whole run of trailing labels. `evilexample.com` has the labels `evilexample` and `com`. It shares the last eleven characters and nothing else, and anyone can register it.

The `host === COMPANY_DOMAIN` clause is a clue: the author thought about the bare domain, so the second clause was meant to mean "a subdomain". A subdomain always has a dot before the parent name.

### Why it matters
This is not only a redirect to a convincing page. Line 26 issues a ticket before the redirect, so the attacker's server receives a working credential in the query string. A user with an existing portal session clicks one link and sees nothing unusual, and the attacker redeems the ticket at any company app and is signed in as them.

The tests that usually guard such a function, a real subdomain, `attacker.net` and `example.com.attacker.net`, all pass. Only a look-alike that ends with the name fails, and nobody writes that case unless they know to.

### Fixed version
Line 21 requires the dot before the company domain.

```typescript
import { issueTicket } from './tickets';

const COMPANY_DOMAIN = 'example.com';
const FALLBACK_URL = 'https://app.example.com/';
const MAX_URL_LENGTH = 2048;

function returnTarget(raw: string | undefined): URL {
  const fallback = new URL(FALLBACK_URL);
  if (!raw || raw.length > MAX_URL_LENGTH) return fallback;

  let url: URL;
  try {
    url = new URL(raw, FALLBACK_URL);
  } catch {
    return fallback;
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return fallback;
  }
  const host = url.hostname;
  return host === COMPANY_DOMAIN || host.endsWith(`.${COMPANY_DOMAIN}`) ? url : fallback;
}

export async function returnToApp(userId: string, returnTo: string | undefined): Promise<string> {
  const target = returnTarget(returnTo);
  const ticket = await issueTicket(userId);
  target.searchParams.set('ticket', ticket);
  return target.href;
}
```

`URL` lowercases the hostname and converts international names to their ASCII form, so the comparison needs no case folding. An explicit set of the hosts that redeem tickets is stronger still: it also leaves out subdomains that serve other people's content.

### Takeaways
- Compare hostnames by whole labels: a trusted subdomain ends with a dot plus the parent domain, and a bare `endsWith` on the name also trusts look-alike domains anyone can register.
- When a redirect carries a credential, an open redirect hands that credential to the attacker. Bind tokens to the audience they were issued for.
- Test allowlists with look-alikes on both ends: `evilexample.com` and `example.com.attacker.net`.

### Go deeper
- OWASP Cheat Sheet Series, "Unvalidated Redirects and Forwards Cheat Sheet".
- WHATWG URL Standard, the section on host parsing.
- RFC 6265, "HTTP State Management Mechanism", section 5.1.3 on domain matching.
