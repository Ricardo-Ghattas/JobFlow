# ADR-002: Database Selection


## 1. Context

JobFlow is a distributed job processing platform that requires reliable and persistent storage for job submissions, execution states, retry attempts, audit history, and idempotency records.

Since multiple worker processes may interact with the same database concurrently, the database must provide strong transactional guarantees, concurrency control, and data integrity.

The database must support:

- ACID transactions.
- Durable job persistence.
- Atomic job state transitions.
- Concurrent read and write operations.
- Referential integrity.
- Unique constraints for idempotency.
- Efficient filtering and pagination.
- Transactional outbox implementation.
- Flexible storage of job payloads.

## 2. Alternatives Considered

| Database | Advantages | Disadvantages |
|---|---|---|
| PostgreSQL | ACID transactions, JSONB, advanced indexing, strong concurrency control | Requires database administration and schema migrations |
| MySQL | Reliable transactions, mature ecosystem, widespread adoption | Different advanced querying and indexing capabilities |
| MongoDB | Flexible document schema, horizontal scaling capabilities | Relational integrity and multi-document consistency require additional design considerations |
| Redis | Fast access, native data structures, queue integration | Persistence and durability depend on configuration; less suitable as the authoritative relational data store |

## 3. Decision

PostgreSQL has been selected as the primary database for JobFlow, with Prisma serving as the ORM and database migration tool.

PostgreSQL will act as the authoritative source of truth, while Redis and BullMQ will handle asynchronous job dispatching and execution coordination.

Redis will not be responsible for storing the authoritative job lifecycle.

## 4. Rationale

### 4.1 Transactional Guarantees

PostgreSQL supports ACID transactions, allowing related database operations to succeed or fail together.

When a job is submitted, the following operations must execute within a single transaction:

1. Create the job record.
2. Create the initial audit event.
3. Create the corresponding outbox event.

If any operation fails, the entire transaction is rolled back.

### 4.2 Concurrency Control

Multiple workers may attempt to claim or update the same job simultaneously.

PostgreSQL provides concurrency control mechanisms, including atomic conditional updates, row-level locking, and transaction isolation.

These mechanisms will be used to prevent conflicting state transitions and unauthorized job claims.

### 4.3 Data Integrity

Primary keys, foreign keys, unique constraints, and check constraints will help enforce database-level integrity.

For example, a unique constraint on the combination of `tenant_id` and `key` in the idempotency table will prevent duplicate logical submissions.

### 4.4 Flexible Payload Storage

JobFlow supports different job types with different payload structures.

PostgreSQL's JSONB data type allows job-specific payloads and metadata to be stored without requiring a separate database table for every job type.

### 4.5 Transactional Outbox

PostgreSQL supports the transactional outbox pattern by allowing job records and pending queue events to be persisted within the same transaction.

An independent outbox relay will publish pending events to Redis through BullMQ.

Duplicate publications must be handled safely, and reconciliation mechanisms will be introduced to recover stranded jobs.

## 5. Database Responsibilities

| Table | Responsibility |
|---|---|
| `jobs` | Store job records and current execution states |
| `job_attempts` | Track individual execution attempts |
| `job_events` | Maintain an auditable history of job events |
| `idempotency_keys` | Prevent duplicate logical job submissions |
| `outbox_events` | Persist pending queue publications |

## 6. Consequences

### Positive

- Strong transactional consistency.
- Durable job persistence.
- Reliable state management.
- Database-enforced data integrity.
- Support for concurrent worker processes.
- Efficient querying through indexes.
- Support for recovery mechanisms.

### Negative

- Additional operational complexity.
- Database migrations must be managed carefully.
- Lock contention may occur under high concurrency.
- Database connections must be managed efficiently.
- PostgreSQL may become a bottleneck as workloads increase.
- Backups, replication, and recovery procedures must be maintained.

## 7. Future Considerations

As the platform scales, the following improvements may be considered:

- Connection pooling.
- Query optimization and indexing.
- Database replication.
- Table partitioning.
- Automated backups and recovery.
- High-availability database configurations.
- Retention policies for historical job records.

These improvements will be introduced based on measured performance and operational requirements rather than premature optimization.

## 8. Conclusion

PostgreSQL provides the transactional reliability, concurrency control, data integrity, and flexibility required by JobFlow.

Its selection prioritizes correctness and recoverability while providing a foundation for future scalability.