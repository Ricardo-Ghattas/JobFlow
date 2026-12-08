import { Prisma, type PrismaClient } from "../../../generated/prisma/client.js";
import type { Job } from "../domain/job.entity.js";
import { JobStatus } from "../domain/job-status.js";
import type { JobRepository } from "../domain/job.repository.js";
import type { JobEventInput, ListJobsOptions, ListJobsResult } from "../domain/IRepo.js";
import { JobVersionConflictError } from "../application/application.errors.js";
import { JobMapper } from "./job.mapper.js";

const MAX_INT = 2_147_483_647;

export class PrismaJobRepository implements JobRepository {
    // Inject the generated client at the composition root.
    constructor(private readonly prisma: PrismaClient) {}

    public async create(job: Job): Promise<Job> {
        // Only a new, unmodified job belongs in this operation.
        if (job.getId() !== null || job.getStatus() !== JobStatus.QUEUED ||
            job.getVersion() !== 0 || job.getAttempts() !== 0) {
            throw new Error("Only new jobs can be created.");
        }

        return this.prisma.$transaction(async (tx) => {
            // 1. Insert the job and obtain the generated ID.
            const row = await tx.jobs.create({ data: JobMapper.toCreate(job) });

            // 2. Record the initial audit event.
            await tx.job_events.create({
                data: {
                    job_id: row.id,
                    event_type: "JOB_CREATED",
                    details: { status: row.status, version: row.version },
                    occurred_at: row.created_at,
                },
            });

            // 3. Record the dispatch intent in the same transaction.
            // The relay in Milestone 2 will publish this to BullMQ.
            await this.recordDispatch(tx, row.id, row.tenant_id, row.version,
                row.priority, row.created_at);

            // Mapping inside the transaction also rolls back on invalid state.
            return JobMapper.toDomain(row);
        });
    }

    public async findById(tenantId: number, jobId: number): Promise<Job | null> {
        this.validateId(tenantId, "tenantId");
        this.validateId(jobId, "jobId");

        // Always scope the lookup to the authenticated tenant.
        const row = await this.prisma.jobs.findFirst({
            where: { id: jobId, tenant_id: tenantId },
        });
        return row === null ? null : JobMapper.toDomain(row);
    }

    public async list(options: ListJobsOptions): Promise<ListJobsResult> {
        this.validateId(options.tenantId, "tenantId");
        if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100) {
            throw new RangeError("limit must be an integer between 1 and 100.");
        }
        if (options.cursor !== undefined) this.validateId(options.cursor, "cursor");

        // Build filters without passing undefined into Prisma.
        const where: Prisma.jobsWhereInput = { tenant_id: options.tenantId };
        if (options.status !== undefined) where.status = options.status;
        if (options.type !== undefined) where.type = options.type;
        if (options.cursor !== undefined) where.id = { lt: options.cursor };

        // Fetch one extra record to detect whether another page exists.
        // A numeric boundary works even if the cursor row was removed.
        const rows = await this.prisma.jobs.findMany({
            where,
            orderBy: { id: "desc" },
            take: options.limit + 1,
        });
        const hasMore = rows.length > options.limit;
        const page = rows.slice(0, options.limit);
        return {
            jobs: page.map((row) => JobMapper.toDomain(row)),
            nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
            hasMore,
        };
    }

    public async update(job: Job, expectedVersion: number, event: JobEventInput): Promise<Job> {
        const jobId = job.getId();
        if (jobId === null) throw new Error("Cannot update an unpersisted job.");
        this.validateId(jobId, "jobId");
        const tenantId = job.getTenantId();
        this.validateId(tenantId, "tenantId");

        // The current contract persists exactly one domain mutation per audit event.
        if (!Number.isInteger(expectedVersion) || expectedVersion < 0 ||
            expectedVersion >= MAX_INT || job.getVersion() !== expectedVersion + 1) {
            throw new Error("Expected exactly one job version increment.");
        }
        if (typeof event.eventType !== "string" || event.eventType.trim().length === 0) {
            throw new Error("An audit event type is required.");
        }

        return this.prisma.$transaction(async (tx) => {
            // 1. Compare and set in a single SQL update; no read-then-write race.
            const updated = await tx.jobs.updateMany({
                where: { id: jobId, tenant_id: tenantId, version: expectedVersion },
                data: JobMapper.toUpdate(job),
            });
            if (updated.count !== 1) throw new JobVersionConflictError(jobId);

            // 2. Write the audit event only if the state update succeeded.
            await tx.job_events.create({
                data: {
                    job_id: jobId,
                    event_type: event.eventType,
                    details: event.details === undefined ? Prisma.DbNull
                        : event.details === null ? Prisma.JsonNull
                        : event.details as Prisma.InputJsonValue,
                    occurred_at: job.getUpdatedAt(),
                },
            });

            // 3. A legal transition back to QUEUED represents a requeue.
            // Persist the new dispatch intent atomically, not directly to Redis.
            if (job.getStatus() === JobStatus.QUEUED) {
                await this.recordDispatch(tx, jobId, tenantId, job.getVersion(),
                    job.getPriority(), job.getUpdatedAt());
            }

            // 4. Read the persisted state within the same transaction.
            const row = await tx.jobs.findFirstOrThrow({
                where: { id: jobId, tenant_id: tenantId },
            });
            return JobMapper.toDomain(row);
        });
    }

    public async exists(tenantId: number, jobId: number): Promise<boolean> {
        this.validateId(tenantId, "tenantId");
        this.validateId(jobId, "jobId");
        const row = await this.prisma.jobs.findFirst({
            where: { id: jobId, tenant_id: tenantId },
            select: { id: true },
        });
        return row !== null;
    }

    public async count(tenantId: number, status?: JobStatus): Promise<number> {
        this.validateId(tenantId, "tenantId");
        const where: Prisma.jobsWhereInput = { tenant_id: tenantId };
        if (status !== undefined) where.status = status;
        return this.prisma.jobs.count({ where });
    }

    private async recordDispatch(
        tx: Prisma.TransactionClient,
        jobId: number,
        tenantId: number,
        version: number,
        priority: number,
        occurredAt: Date,
    ): Promise<void> {
        // The outbox row ID can serve as the relay's stable delivery identity.
        // The worker must still atomically claim the job before executing it.
        await tx.outbox_events.create({
            data: {
                aggregate_id: jobId,
                event_type: "JOB_QUEUED",
                payload: { jobId, tenantId, version, priority },
                created_at: occurredAt,
            },
        });
    }

    private validateId(value: number, field: string): void {
        if (!Number.isInteger(value) || value < 1 || value > MAX_INT) {
            throw new RangeError(`${field} must be a positive PostgreSQL integer.`);
        }
    }
}
