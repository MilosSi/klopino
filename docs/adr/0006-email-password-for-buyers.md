# 0006 — Buyers sign in with email and password, not a phone code

Status: accepted. Supersedes the original phone + one-time-code plan.

## Context

The first design signed buyers in with a phone number and an SMS code. That makes a ban harder to
evade (a new account needs a new phone number), but SMS delivery to Serbian numbers was
expensive enough to matter at pilot scale.

## Decision

Buyers register with name, email and password (argon2id). The email must be verified before the
first reservation; browsing does not require it. The phone number is required but not verified:
it is used for contact and for the venue's lookup when the buyer's phone is dead (S9), and it is
not unique, so nobody can block another person's number by registering it.

The SMS and one-time-code code was first kept switched off as a fallback and was later removed,
since it had no path to production.

## Consequences

- No per-login cost and no SMS provider to integrate.
- A banned buyer can register again with a new email address. The cost of that abuse is bounded:
  payment happens at pickup, so a no-show costs a venue one prepared bag, not money. Phone
  verification at the first reservation is the documented next step if evasion shows up.
- Email delivery becomes a dependency of sign-up. Sending failures are logged and the endpoint
  still answers neutrally, so an outage does not reveal which addresses exist.
