# JobFlow — Jobs tests

Copy this `tests/` folder into the repository root (merge with existing tests; do not replace unrelated files). The suite expects the earlier Job entity and application/infrastructure/presentation ZIPs, and the `src/app.ts` supplied with this response (`createApp(repository, authenticate, checkReadiness?)`).

## Install / run

```bash
npm install express
npm install -D @types/express vitest
npx prisma generate
npx tsc --noEmit
npx vitest run tests/unit/job.entity.test.ts tests/unit/job.use-cases.test.ts tests/integration/jobs.http.test.ts
```

The first two suites test domain and use-case behavior with no external services. The HTTP suite starts a real Express app on a random localhost port using an isolated in-memory repository and test-only fake auth. It does not test real API key hashing, Prisma, Redis or worker processes.

## Optional database integration

Use a **disposable separate PostgreSQL database**, never production or your development database. Create the database and apply your project's migrations to it. Set `TEST_DATABASE_URL` to its connection URL. For Prisma migrate, temporarily override `DATABASE_URL` just for that command, ensuring your Prisma config reads it:

```bash
export TEST_DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/jobflow_test'
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
JOBFLOW_RUN_DB_TESTS=1 npx vitest run tests/integration/prisma-job.repository.test.ts
```

The database suite is skipped by default and never falls back to DATABASE_URL. It creates unique tenant fixtures and deletes only rows associated with those tenants in cleanup. No workers or outbox relay should be running against the test database. The transaction rollback test uses an invalid NUL character in an audit event type to force PostgreSQL to reject the write; if your repository adds earlier validation, that test should be adapted to inject an actual database write failure.

## Coverage

- Domain: creation/defaults, invalid input, rehydration, defensive copies, transitions, retry dates, attempts, cancellation, versioning and failure atomicity.
- Application: tenant isolation, pagination, errors, idempotent cancellation, bounded conflict retries.
- HTTP: authentication contract, validation, DTO sanitization, status codes, routing and pagination.
- Database (opt-in): persistence, tenant isolation, audit/outbox writes, optimistic concurrency, requeue dispatch and rollback.

The suite is based on the generated source files, not the user's unprovided local changes. Syntax can be checked separately from runtime behavior. Run the commands locally to establish actual test results; full type-checking and runtime execution have not been performed against the local project. Auth, worker recovery and real end-to-end deployment tests are future work.
