# Architecture decision records

Short records of the decisions that shaped the codebase. They were written down retrospectively,
while preparing the repository for publication, from the code, the tests and the project's
working notes. Each one states what was decided, what it costs, and where to see it in the code.

| ADR | Decision |
|---|---|
| [0001](0001-payment-at-pickup.md) | Buyers pay at the venue; the platform bills venues monthly |
| [0002](0002-pure-state-machine.md) | Reservation status changes only through a pure state machine |
| [0003](0003-schema-as-source-of-truth.md) | The Drizzle schema is the single source for types and validation |
| [0004](0004-single-instance.md) | One API instance runs the scheduled jobs and the rate limiter |
| [0005](0005-notifications-after-commit.md) | Notifications are sent after commit, at most once, without an outbox |
| [0006](0006-email-password-for-buyers.md) | Buyers sign in with email and password, not a phone code |
| [0007](0007-single-server-deployment.md) | One server, Docker Compose, migrate then swap |
