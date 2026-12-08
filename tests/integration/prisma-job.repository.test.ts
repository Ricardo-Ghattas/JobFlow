import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { PrismaJobRepository } from "../../src/modules/jobs/infrastructure/prisma-job.repository.js";
import { JobVersionConflictError } from "../../src/modules/jobs/application/application.errors.js";
import { JobStatus } from "../../src/modules/jobs/domain/job-status.js";
import { newJob } from "../helpers/jobs.fixture.js";

// Never fall back to DATABASE_URL. Explicitly opt into a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const enabled = process.env.JOBFLOW_RUN_DB_TESTS === "1" && !!databaseUrl;
let prisma: PrismaClient | undefined;
let repository: PrismaJobRepository;
const tenantIds: number[] = [];

// Every test uses a fresh tenant; cleanup never truncates shared tables.
async function tenant(): Promise<number> {
    const row = await prisma!.tenants.create({ data: { name: "JobFlow test", slug: `test-${randomUUID()}` } });
    tenantIds.push(row.id);
    return row.id;
}

describe.skipIf(!enabled)("PrismaJobRepository (disposable PostgreSQL database)", () => {
    beforeAll(async () => {
        prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
        await prisma.$connect();
        repository = new PrismaJobRepository(prisma);
    });
    afterAll(async () => {
        if (!prisma) return;
        try {
            if (tenantIds.length > 0) {
                await prisma.$transaction(async tx => {
                    const jobs = await tx.jobs.findMany({ where: { tenant_id: { in: tenantIds } }, select: { id: true } });
                    const ids = jobs.map(job => job.id);
                    await tx.outbox_events.deleteMany({ where: { aggregate_id: { in: ids } } });
                    await tx.job_events.deleteMany({ where: { job_id: { in: ids } } });
                    await tx.job_attempts.deleteMany({ where: { job_id: { in: ids } } });
                    await tx.idempotency_keys.deleteMany({ where: { tenant_id: { in: tenantIds } } });
                    await tx.jobs.deleteMany({ where: { tenant_id: { in: tenantIds } } });
                    await tx.api_keys.deleteMany({ where: { tenant_id: { in: tenantIds } } });
                    await tx.tenants.deleteMany({ where: { id: { in: tenantIds } } });
                });
            }
        } finally { await prisma.$disconnect(); }
    });
    it("persists job, initial audit and outbox together", async () => {
        const tenantId = await tenant();
        const job = await repository.create(newJob(tenantId));
        const id = job.getId()!;
        expect(id).toBeGreaterThan(0); expect(job.getStatus()).toBe(JobStatus.QUEUED);
        expect((await repository.findById(tenantId, id))?.getPayload()).toEqual({ reportId: 42 });
        expect(await prisma!.job_events.findMany({ where: { job_id: id } })).toMatchObject([{ event_type: "JOB_CREATED" }]);
        expect(await prisma!.outbox_events.findMany({ where: { aggregate_id: id } })).toMatchObject([
            { event_type: "JOB_QUEUED", dispatched_at: null, payload: { jobId: id, tenantId, version: 0, priority: 5 } }
        ]);
    });
    it("isolates tenant reads, counts and paginates without duplicate rows", async () => {
        const a = await tenant(); const b = await tenant();
        const first = await repository.create(newJob(a));
        const hidden = await repository.create(newJob(b));
        const last = await repository.create(newJob(a));
        expect(await repository.findById(a, hidden.getId()!)).toBeNull();
        expect(await repository.exists(a, hidden.getId()!)).toBe(false);
        expect(await repository.count(a, JobStatus.QUEUED)).toBe(2);
        const page = await repository.list({ tenantId: a, limit: 1, status: JobStatus.QUEUED });
        expect(page.jobs.map(j => j.getId())).toEqual([last.getId()]); expect(page.hasMore).toBe(true);
        const next = await repository.list({ tenantId: a, limit: 1, cursor: page.nextCursor! });
        expect(next.jobs.map(j => j.getId())).toEqual([first.getId()]); expect(next.nextCursor).toBeNull();
    });
    it("allows exactly one winner for two concurrent updates using the same version", async () => {
        const tenantId = await tenant(); const created = await repository.create(newJob(tenantId));
        const id = created.getId()!;
        const a = (await repository.findById(tenantId, id))!;
        const b = (await repository.findById(tenantId, id))!;
        a.start(); b.start();
        const results = await Promise.allSettled([
            repository.update(a, 0, { eventType: "JOB_STARTED" }),
            repository.update(b, 0, { eventType: "JOB_STARTED" }),
        ]);
        expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find(r => r.status === "rejected");
        expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(JobVersionConflictError);
        expect((await repository.findById(tenantId, id))?.getVersion()).toBe(1);
        expect(await prisma!.job_events.count({ where: { job_id: id, event_type: "JOB_STARTED" } })).toBe(1);
    });
    it("records a second dispatch intent when a retry is requeued", async () => {
        const tenantId = await tenant(); const job = await repository.create(newJob(tenantId));
        const id = job.getId()!;
        job.start(); const running = await repository.update(job, 0, { eventType: "JOB_STARTED" });
        const now = running.getUpdatedAt(); const due = new Date(now.getTime() + 1000);
        running.scheduleRetry(due, "TEMP", "try again", now);
        const waiting = await repository.update(running, 1, { eventType: "JOB_RETRY_SCHEDULED" });
        waiting.requeue(due); await repository.update(waiting, 2, { eventType: "JOB_REQUEUED" });
        const events = await prisma!.outbox_events.findMany({ where: { aggregate_id: id }, orderBy: { id: "asc" } });
        expect(events).toHaveLength(2); expect(events[1]?.payload).toMatchObject({ jobId: id, version: 3 });
    });
    it("rolls back an update if writing its audit record fails", async () => {
        const tenantId = await tenant(); const job = await repository.create(newJob(tenantId));
        const id = job.getId()!; job.cancel();
        // PostgreSQL text cannot contain NUL. The repository accepts this nonempty
        // event type, but the database rejects it during the transaction.
        await expect(repository.update(job, 0, { eventType: "INVALID\u0000EVENT" })).rejects.toThrow();
        const stored = await repository.findById(tenantId, id);
        expect(stored?.getStatus()).toBe(JobStatus.QUEUED); expect(stored?.getVersion()).toBe(0);
        expect(await prisma!.job_events.count({ where: { job_id: id } })).toBe(1);
    });
});
