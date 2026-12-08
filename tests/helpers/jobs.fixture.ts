import { Job } from "../../src/modules/jobs/domain/job.entity.js";
import type { JobSchema } from "../../src/modules/jobs/domain/IJob.js";
import { JobStatus } from "../../src/modules/jobs/domain/job-status.js";
import type { JobRepository } from "../../src/modules/jobs/domain/job.repository.js";
import type { JobEventInput, ListJobsOptions, ListJobsResult } from "../../src/modules/jobs/domain/IRepo.js";
import { JobVersionConflictError } from "../../src/modules/jobs/application/application.errors.js";

// Snapshot every field through the public domain API; no private state access.
export function snapshot(job: Job, id = job.getId()): JobSchema {
    return {
        id, tenantId: job.getTenantId(), type: job.getType(),
        payload: job.getPayload(), priority: job.getPriority(),
        maxAttempts: job.getMaxAttempts(), payloadVersion: job.getPayloadVersion(),
        status: job.getStatus(), attempts: job.getAttempts(), version: job.getVersion(),
        createdAt: job.getCreatedAt(), updatedAt: job.getUpdatedAt(),
        result: job.getResult(), errorCode: job.getErrorCode(), errorMessage: job.getErrorMessage(),
        startedAt: job.getStartedAt(), completedAt: job.getCompletedAt(),
        nextRetryAt: job.getNextRetryAt(), cancelRequestedAt: job.getCancelRequestedAt(),
    };
}

export function newJob(tenantId = 1, maxAttempts = 3): Job {
    return Job.create({ tenantId, type: "generate_report", payload: { reportId: 42 }, maxAttempts });
}

// Test double only. Copies ensure that uncommitted mutations cannot leak into storage.
// Real atomic SQL writes and rollback are covered by PostgreSQL integration tests.
export class MemoryJobRepository implements JobRepository {
    private readonly rows = new Map<number, JobSchema>();
    private nextId = 1;
    public readonly events: { jobId: number; event: JobEventInput }[] = [];

    async create(job: Job): Promise<Job> {
        const id = this.nextId++;
        this.rows.set(id, snapshot(job, id));
        this.events.push({ jobId: id, event: { eventType: "JOB_CREATED" } });
        return Job.rehydrate(snapshot(job, id));
    }

    async findById(tenantId: number, jobId: number): Promise<Job | null> {
        const row = this.rows.get(jobId);
        return row && row.tenantId === tenantId ? Job.rehydrate(row) : null;
    }

    async list(options: ListJobsOptions): Promise<ListJobsResult> {
        const rows = [...this.rows.values()].filter((r) =>
            r.tenantId === options.tenantId &&
            (options.status === undefined || r.status === options.status) &&
            (options.type === undefined || r.type === options.type) &&
            (options.cursor === undefined || (r.id !== null && r.id < options.cursor))
        ).sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
        const hasMore = rows.length > options.limit;
        const page = rows.slice(0, options.limit);
        return { jobs: page.map((row) => Job.rehydrate(row)), hasMore,
            nextCursor: hasMore ? page.at(-1)?.id ?? null : null };
    }

    async update(job: Job, expectedVersion: number, event: JobEventInput): Promise<Job> {
        const id = job.getId();
        if (id === null) throw new Error("Unpersisted job");
        const row = this.rows.get(id);
        if (!row || row.tenantId !== job.getTenantId() || row.version !== expectedVersion) {
            throw new JobVersionConflictError(id);
        }
        if (job.getVersion() !== expectedVersion + 1) throw new Error("Invalid version increment");
        this.rows.set(id, snapshot(job));
        this.events.push({ jobId: id, event: structuredClone(event) });
        return Job.rehydrate(snapshot(job));
    }

    async exists(tenantId: number, jobId: number): Promise<boolean> {
        return (await this.findById(tenantId, jobId)) !== null;
    }

    async count(tenantId: number, status?: JobStatus): Promise<number> {
        return [...this.rows.values()].filter((r) => r.tenantId === tenantId &&
            (status === undefined || r.status === status)).length;
    }
}
