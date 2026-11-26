# JobFlow — System Architecture

## 1. Overview

JobFlow is a distributed job processing platform designed to execute long-running tasks asynchronously across multiple independent worker processes.

The platform allows client applications to submit jobs, monitor their execution status, retrieve results, and request cancellation without blocking the main application.

JobFlow is workload-independent, allowing developers to register different job handlers without modifying the underlying processing infrastructure.

## 2. Architecture Goals

- Asynchronous job execution.
- Horizontal scalability.
- Fault tolerance and crash recovery.
- Durable job persistence.
- At-least-once delivery.
- Idempotent business operations.
- Separation of concerns.
- Concurrent job processing.
- System observability.
- Multi-tenant isolation.

## 3. Architecture Style

JobFlow follows a modular monolith architecture combined with independently running worker processes.

The application follows Domain-Driven Design (DDD) and Clean Architecture principles to separate business logic from infrastructure and external dependencies.

The application is organized into four primary layers:

| Layer | Responsibility |
|---|---|
| Presentation | HTTP requests, controllers, routes and validation |
| Application | Use cases and workflow orchestration |
| Domain | Business rules, entities and state transitions |
| Infrastructure | Database, message queues and external integrations |

Dependencies point inward toward the domain. Business logic remains independent of Express, Prisma, Redis, and BullMQ.

## 4. System Components

### 4.1 REST API

The REST API is implemented using Express.js and TypeScript.

Responsibilities:

- Authenticate client applications.
- Validate incoming requests.
- Enforce rate limits and tenant isolation.
- Accept job submissions.
- Retrieve job information.
- Handle cancellation requests.

### 4.2 Job Service

The Job Service manages the lifecycle of submitted jobs.

Responsibilities:

- Create and persist jobs.
- Enforce valid state transitions.
- Maintain execution history.
- Manage idempotency.
- Coordinate retry and cancellation policies.
- Record audit events.

### 4.3 PostgreSQL

PostgreSQL acts as the authoritative source of truth for JobFlow.

It stores:

- Job records.
- Job execution attempts.
- Job lifecycle events.
- Idempotency keys.
- Transactional outbox events.

Database transactions and atomic operations are used to maintain consistency and prevent race conditions.

### 4.4 Redis and BullMQ

Redis provides the storage infrastructure used by BullMQ to manage distributed job queues.

BullMQ is responsible for:

- Job dispatching.
- Worker coordination.
- Delayed execution.
- Retry scheduling.
- Queue concurrency management.
- Stalled-job detection.

Queue messages contain job identifiers, allowing workers to retrieve authoritative job information from PostgreSQL.

### 4.5 Outbox Relay

The Outbox Relay ensures that durably persisted jobs can be published to the message queue.

When a job is created, its record and corresponding outbox event are committed within the same PostgreSQL transaction.

The relay subsequently publishes the event to BullMQ. Failed publications remain recoverable and are retried.

Duplicate publications must be handled safely.

### 4.6 Worker Pool

Workers are independent processes responsible for executing jobs.

Each worker retrieves jobs from the queue, claims execution atomically, resolves the appropriate job handler, performs the required operation, and records the execution outcome.

Multiple workers can operate concurrently, allowing the platform to scale horizontally.

### 4.7 Handler Registry

The Handler Registry maps job types to their corresponding execution handlers.

Example job types include:

- Document processing.
- Report generation.
- Image processing.
- Email notifications.
- Data synchronization.

This design separates workload-specific logic from the job processing infrastructure.

## 5. Job Execution Workflow

1. A client submits a job through the REST API.
2. The API authenticates and validates the request.
3. The Job Service persists the job and outbox event in a database transaction.
4. The API returns an HTTP 202 Accepted response containing the job identifier.
5. The Outbox Relay publishes the job to BullMQ.
6. An available worker receives and claims the job.
7. The worker retrieves the appropriate handler.
8. The handler executes the requested operation.
9. The worker records the execution result in PostgreSQL.
10. The client retrieves the updated job status through the REST API.

## 6. Job Lifecycle

Every job follows a predefined state machine.

| State | Description |
|---|---|
| QUEUED | Waiting for execution |
| RUNNING | Currently being executed |
| SUCCEEDED | Successfully completed |
| FAILED | Permanently failed |
| RETRY_WAIT | Waiting for another execution attempt |
| CANCELLED | Cancelled before or during execution, where supported |

State transitions are enforced atomically to prevent conflicting updates from concurrent processes.

Terminal states cannot transition into active states.

Running-job cancellation requires cooperative cancellation and worker acknowledgement.

## 7. Reliability and Fault Tolerance

### 7.1 Delivery Guarantee

JobFlow is designed for at-least-once delivery.

A job may be delivered or executed multiple times due to worker crashes, network failures, or retry mechanisms.

JobFlow does not guarantee exactly-once execution.

### 7.2 Idempotency

Idempotency prevents duplicate business effects when jobs are submitted or executed multiple times.

The platform supports submission-level idempotency keys, while individual handlers are responsible for ensuring that repeated execution does not produce unintended side effects.

### 7.3 Retry Mechanism

Recoverable failures trigger retries using exponential backoff and configurable attempt limits.

Jobs that exceed their retry limit are marked as permanently failed and retained for investigation.

### 7.4 Crash Recovery

If a worker crashes during execution, the platform detects the stalled job and makes it recoverable.

Execution leases and attempt identifiers prevent stale workers from incorrectly updating newer execution attempts.

### 7.5 Transactional Outbox

The transactional outbox pattern prevents jobs from being silently lost between database persistence and queue publication.

A reconciliation mechanism detects jobs that remain unprocessed because of queue failures or lost messages.

## 8. Concurrency Management

JobFlow supports multiple workers and configurable execution concurrency.

Concurrency is controlled using:

- Atomic database operations.
- Database transactions.
- Unique constraints.
- Worker concurrency limits.
- Execution leases.
- Idempotent job handlers.

CPU-intensive workloads may execute in isolated processes to avoid blocking the Node.js event loop.

## 9. Scalability

JobFlow supports horizontal scaling by increasing the number of API instances and worker processes.

The API remains stateless, while PostgreSQL and Redis maintain shared persistent and coordination state.

Backpressure, tenant quotas, and bounded concurrency prevent excessive workloads from overwhelming system resources.

## 10. Security

The platform implements:

- API authentication.
- Tenant-level authorization.
- Input validation.
- Rate limiting.
- Payload size restrictions.
- Secure credential management.
- Sanitized error responses.
- Audit logging.

Clients can only access jobs belonging to their authorized tenant.

## 11. Observability

JobFlow uses structured logging, metrics, and distributed tracing to monitor system behavior.

The primary operational metrics include:

- Request throughput.
- API response latency.
- Queue depth.
- Queue waiting time.
- Job execution duration.
- Job completion rate.
- Failure rate.
- Retry rate.
- Worker resource utilization.

Prometheus collects metrics, Grafana provides visualization, and OpenTelemetry provides distributed tracing.

## 12. Technology Stack

| Technology | Purpose |
|---|---|
| TypeScript | Programming language |
| Node.js | Runtime environment |
| Express.js | REST API framework |
| PostgreSQL | Persistent storage |
| Prisma | Object-relational mapping |
| Redis | Queue storage |
| BullMQ | Distributed job queue |
| Zod | Request validation |
| Pino | Structured logging |
| Docker | Containerization |
| Vitest | Automated testing |
| Testcontainers | Integration testing |
| k6 | Performance testing |
| OpenTelemetry | Distributed tracing |
| Prometheus | Metrics collection |
| Grafana | Monitoring dashboards |

## 13. Testing Strategy

JobFlow's reliability is evaluated through:

- Unit testing.
- Integration testing.
- Concurrency testing.
- Fault-injection testing.
- Load testing.
- Worker crash recovery testing.
- Duplicate submission testing.
- Database and queue outage testing.

## 14. Architecture Constraints

- PostgreSQL is the authoritative source of job state.
- Queue messages may be delivered multiple times.
- Exactly-once execution is not guaranteed.
- Running jobs cannot always be cancelled.
- External side effects require handler-specific idempotency mechanisms.
- Distributed infrastructure introduces operational complexity.

## 15. Implementation Status

This document describes the proposed target architecture of JobFlow.

Components will be implemented incrementally, beginning with the REST API, domain model, and persistent job storage before introducing distributed execution, reliability mechanisms, and observability.

Architectural decisions and trade-offs will be documented separately using Architecture Decision Records (ADRs).