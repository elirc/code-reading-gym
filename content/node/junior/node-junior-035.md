---
id: node-junior-035
title: Customer email sender
headline: One trailing boolean picks plain text and also drops the unsubscribe link
lang: node
level: junior
kind: smell
topic: api-naming
tags: [flag-argument, positional-boolean, unsubscribe-link, mail-headers]
smells: [Flag Argument]
refactorings: [Remove Flag Argument]
bug_class: null
domain: notifications
context: The mail module of a parcel-delivery service. Every email the service sends to customers goes through this file; `transport` wraps the email provider's API.
est_minutes: 5
path: api-compatibility
notice_first: L7-9
questions_in_order: true
---

## Code

```javascript
import { transport } from './transport.js';
import { renderHtml } from './templates.js';
import { unsubscribeUrl } from './links.js';

const FROM = 'Parcelly <hello@parcelly.example>';

export async function sendMail(to, subject, body, plain = false) {
  const message = { from: FROM, to, subject };
  if (plain) {
    message.text = body;
  } else {
    const link = unsubscribeUrl(to);
    message.html = renderHtml(body, { unsubscribeLink: link });
    message.text = `${body}\n\nUnsubscribe: ${link}`;
    message.headers = { 'List-Unsubscribe': `<${link}>` };
  }
  const { messageId } = await transport.send(message);
  return messageId;
}

export function sendPasswordReset(user, resetLink) {
  const body = `Someone asked to reset your password. Choose a new one here: ${resetLink}`;
  return sendMail(user.email, 'Reset your Parcelly password', body, true);
}

export function sendDeliveryUpdate(user, parcel) {
  const subject = `Parcel ${parcel.trackingCode}: ${parcel.status}`;
  const body = `Your parcel ${parcel.trackingCode} is ${parcel.status}. Expected ${parcel.eta}.`;
  return sendMail(user.email, subject, body, false);
}

export function sendWeeklyDigest(user, digest) {
  const body = `This week you sent ${digest.sent} parcels and received ${digest.received}.`;
  return sendMail(user.email, 'Your week with Parcelly', body);
}
```

## Questions

### Q1 mcq
What does the message that `sendPasswordReset` hands to `transport.send` contain, besides the sender, recipient and subject?
- [x] A text body only, with no unsubscribe link and no `List-Unsubscribe` header
  why: `true` takes the first branch, which sets the text and nothing else.
- [ ] A text body and an HTML body, with no unsubscribe link
  why: Reads `true` as "skip the footer" and assumes the HTML is still rendered.
- [ ] A text body that ends with the unsubscribe link, and no HTML body
  why: Reads `true` as "plain text" only, as the parameter name suggests, and expects the link to stay.
- [ ] An HTML body and a text body, both with the unsubscribe link
  why: Assumes a positional `true` at the end of a call is some minor option that leaves the content alone.
> The fourth argument is `plain`, and the plain branch sets `message.text = body` and stops. The link, the HTML body and the header are all built in the other branch. That is right for a password reset, which nobody should be able to unsubscribe from, but nothing at the call site says so.

### Q2 line
Which line ties the choice of a plain-text body to the choice of leaving out the unsubscribe link?
answer: 9
> Line 9 is the only branch in the function, and both decisions hang off it: the text-only body and, in the `else`, everything to do with unsubscribing. A caller cannot ask for one without the other.

### Q3 short
Some customers have asked for the weekly digest in plain text. A teammate changes `sendWeeklyDigest` to pass `user.prefersPlainText` as the fourth argument. What do those customers now receive, and why is the change easy to approve?
answer: They get a plain-text digest with no unsubscribe link and no `List-Unsubscribe` header, so they can no longer opt out of a marketing email. The change looks like a format choice, because nothing at the call site says the same flag also controls unsubscribing.
point: The digest loses its unsubscribe link and header for those customers.
point: The one boolean controls two separate decisions: format and unsubscribing.
point: The call site reads as a format choice and gives no hint of the second one.
> A reviewer sees `sendMail(user.email, 'Your week with Parcelly', body, user.prefersPlainText)` and nods. Bulk mail without a working unsubscribe breaks anti-spam rules and the large mailbox providers' sender requirements. In the improved version the same request needs an explicit new option on `sendSubscribedMail`, and the footer is not part of it.

## Review

- L7 | smell | `plain` is a boolean that switches between two kinds of email, so every call ends in a bare `true` or `false` that cannot be read without opening this function. Replace the flag with two functions named for the kind of mail: account mail and mail the customer has subscribed to.
- L9-16 | smell | One flag makes two decisions: whether there is an HTML body, and whether the customer can unsubscribe. A plain-text newsletter cannot be expressed, and asking for one silently removes the opt-out. Keep the two decisions apart so that format can change without touching unsubscribing.
- L23 | nit | `true` here and `false` on line 29 are the same argument written two ways, and line 34 leaves it out. Three callers, three spellings: the explicit `false` adds nothing a reader can use.
- L12-15 | praise | The link goes into the HTML, the text fallback and the `List-Unsubscribe` header, which is what mailbox providers check for bulk mail. Keep all three together in the subscribed-mail path.
- L17-18 | praise | Returning the provider's `messageId` gives callers something to log and to match against bounce reports, without exposing the provider's whole response.

## Write-up

### What to notice
Start with the last parameter of `sendMail`: a boolean with a default. Then read the calls. `sendMail(user.email, 'Reset your Parcelly password', body, true)` does not say what `true` means; you have to open the function, and every reader of every call site has to do the same.

Inside, look at how much one branch decides. The name `plain` promises a format choice, but the `else` holds the HTML body, the unsubscribe link in the text and the `List-Unsubscribe` header. So `plain` really means "account mail", the kind nobody can opt out of, and plain text is only one consequence. A flag that does two things under the name of one is the most dangerous kind.

### Why it matters
Nothing is wrong today: resets are text-only with no opt-out, and updates and digests carry the link. The cost comes with the next change. Asking for a plain-text digest looks like flipping a format switch and silently removes the customer's way to unsubscribe, which breaks anti-spam rules and the large providers' sender requirements.

### Improved version
`sendMail` becomes two functions named for the kind of mail, and each caller says which kind it sends. Every message sent is the same as before. A plain-text option for subscribed mail is now a separate, visible addition.

```javascript
import { transport } from './transport.js';
import { renderHtml } from './templates.js';
import { unsubscribeUrl } from './links.js';

const FROM = 'Parcelly <hello@parcelly.example>';

async function deliver(message) {
  const { messageId } = await transport.send({ from: FROM, ...message });
  return messageId;
}

export function sendAccountMail(to, subject, body) {
  return deliver({ to, subject, text: body });
}

export function sendSubscribedMail(to, subject, body) {
  const link = unsubscribeUrl(to);
  return deliver({
    to,
    subject,
    html: renderHtml(body, { unsubscribeLink: link }),
    text: `${body}\n\nUnsubscribe: ${link}`,
    headers: { 'List-Unsubscribe': `<${link}>` },
  });
}

export function sendPasswordReset(user, resetLink) {
  const body = `Someone asked to reset your password. Choose a new one here: ${resetLink}`;
  return sendAccountMail(user.email, 'Reset your Parcelly password', body);
}

export function sendDeliveryUpdate(user, parcel) {
  const subject = `Parcel ${parcel.trackingCode}: ${parcel.status}`;
  const body = `Your parcel ${parcel.trackingCode} is ${parcel.status}. Expected ${parcel.eta}.`;
  return sendSubscribedMail(user.email, subject, body);
}

export function sendWeeklyDigest(user, digest) {
  const body = `This week you sent ${digest.sent} parcels and received ${digest.received}.`;
  return sendSubscribedMail(user.email, 'Your week with Parcelly', body);
}
```

`sendMail` is no longer exported, so any other caller fails at import instead of sending the wrong kind of mail.

### Takeaways
- A boolean argument that changes what a function does should become two named functions, especially when one flag quietly controls more than one decision.
- Read a flag's branch, not its name: list everything the branch changes before trusting what the parameter says.
- A bare `true` or `false` at a call site is a question every reader has to answer by opening another file.

### Go deeper
- Martin Fowler, *Refactoring* (2nd ed.), "Remove Flag Argument".
- Martin Fowler, "FlagArgument", bliki article.
- RFC 8058, "Signaling One-Click Functionality for List Email Headers".
