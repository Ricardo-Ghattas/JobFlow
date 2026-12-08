import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateJobUseCase } from "../../src/modules/jobs/application/create-job.use-case.js";
import { GetJobUseCase } from "../../src/modules/jobs/application/get-job.use-case.js";
import { ListJobsUseCase } from "../../src/modules/jobs/application/list-jobs.use-case.js";
import { CancelJobUseCase } from "../../src/modules/jobs/application/cancel-job.use-case.js";
import { InvalidApplicationInputError, JobNotFoundError, JobNotCancellableError, JobVersionConflictError } from "../../src/modules/jobs/application/application.errors.js";
import { JobStatus } from "../../src/modules/jobs/domain/job-status.js";
import { MemoryJobRepository, newJob } from "../helpers/jobs.fixture.js";

let repo: MemoryJobRepository;
const input = { type: "generate_report", payload: { report: 42 } };
beforeEach(() => { repo = new MemoryJobRepository(); });

describe("Jobs application use cases", () => {
    it("creates a persisted job with authenticated tenant overriding extra input", async () => {
        const job = await new CreateJobUseCase(repo).execute(1, { ...input, tenantId: 99 } as typeof input);
        expect(job.getId()).toBe(1); expect(job.getTenantId()).toBe(1);
        expect(job.getStatus()).toBe(JobStatus.QUEUED);
        expect(repo.events).toHaveLength(1);
    });
    it("rejects invalid tenant and type without persisting", async () => {
        const create = new CreateJobUseCase(repo);
        await expect(create.execute(0, input)).rejects.toBeInstanceOf(InvalidApplicationInputError);
        await expect(create.execute(1, { ...input, type: "Not Allowed" })).rejects.toBeInstanceOf(InvalidApplicationInputError);
        expect(await repo.count(1)).toBe(0);
    });
    it("retrieves own jobs and hides jobs belonging to other tenants", async () => {
        const job = await repo.create(newJob()); const get = new GetJobUseCase(repo);
        expect((await get.execute(1, job.getId()!)).getId()).toBe(job.getId());
        await expect(get.execute(2, job.getId()!)).rejects.toBeInstanceOf(JobNotFoundError);
        await expect(get.execute(1, 999)).rejects.toBeInstanceOf(JobNotFoundError);
        await expect(get.execute(1, 0)).rejects.toBeInstanceOf(InvalidApplicationInputError);
    });
    it("defaults list limit and passes filters to repository", async () => {
        const spy = vi.spyOn(repo, "list"); const list = new ListJobsUseCase(repo);
        await list.execute(1);
        expect(spy).toHaveBeenCalledWith({ tenantId: 1, limit: 20 });
        await list.execute(1, { status: JobStatus.QUEUED, type: input.type, cursor: 8, limit: 2 });
        expect(spy).toHaveBeenLastCalledWith({ tenantId: 1, status: JobStatus.QUEUED, type: input.type, cursor: 8, limit: 2 });
    });
    it("rejects invalid pagination and filters", async () => {
        const list = new ListJobsUseCase(repo);
        await expect(list.execute(1, { limit: 101 })).rejects.toBeInstanceOf(InvalidApplicationInputError);
        await expect(list.execute(1, { cursor: 0 })).rejects.toBeInstanceOf(InvalidApplicationInputError);
        await expect(list.execute(1, { status: "UNKNOWN" as JobStatus })).rejects.toBeInstanceOf(InvalidApplicationInputError);
        await expect(list.execute(1, { type: "bad type" })).rejects.toBeInstanceOf(InvalidApplicationInputError);
    });
    it("lists only the tenant's jobs in descending ID order", async () => {
        await repo.create(newJob(1)); await repo.create(newJob(2)); await repo.create(newJob(1));
        const list = new ListJobsUseCase(repo);
        const first = await list.execute(1, { limit: 1 });
        expect(first.jobs.map(j => j.getId())).toEqual([3]); expect(first.nextCursor).toBe(3);
        const second = await list.execute(1, { limit: 1, cursor: first.nextCursor! });
        expect(second.jobs.map(j => j.getId())).toEqual([1]); expect(second.hasMore).toBe(false);
    });
    it("cancels once and writes the audit event with the previous version", async () => {
        const job = await repo.create(newJob()); const cancel = new CancelJobUseCase(repo);
        const update = vi.spyOn(repo, "update");
        const result = await cancel.execute(1, job.getId()!);
        expect(result.getStatus()).toBe(JobStatus.CANCELLED); expect(result.getVersion()).toBe(1);
        expect(update).toHaveBeenCalledWith(expect.anything(), 0, { eventType: "JOB_CANCELLED", details: { previousStatus: JobStatus.QUEUED, newStatus: JobStatus.CANCELLED } });
        await cancel.execute(1, job.getId()!); expect(update).toHaveBeenCalledTimes(1);
    });
    it("hides cross-tenant cancellation and rejects running/terminal jobs in M1", async () => {
        const job = await repo.create(newJob()); const cancel = new CancelJobUseCase(repo);
        await expect(cancel.execute(2, job.getId()!)).rejects.toBeInstanceOf(JobNotFoundError);
        job.start(); const running = await repo.update(job, 0, { eventType: "JOB_STARTED" });
        await expect(cancel.execute(1, job.getId()!)).rejects.toBeInstanceOf(JobNotCancellableError);
        running.succeed({}); await repo.update(running, 1, { eventType: "JOB_SUCCEEDED" });
        await expect(cancel.execute(1, job.getId()!)).rejects.toBeInstanceOf(JobNotCancellableError);
    });
    it("reloads after a version conflict and retries successfully", async () => {
        const job = await repo.create(newJob()); const find = vi.spyOn(repo, "findById");
        const update = vi.spyOn(repo, "update").mockRejectedValueOnce(new JobVersionConflictError(job.getId()!));
        expect((await new CancelJobUseCase(repo).execute(1, job.getId()!)).getStatus()).toBe(JobStatus.CANCELLED);
        expect(find).toHaveBeenCalledTimes(2); expect(update).toHaveBeenCalledTimes(2);
    });
    it("stops after three version conflicts and leaves stored state unchanged", async () => {
        const job = await repo.create(newJob());
        const update = vi.spyOn(repo, "update").mockRejectedValue(new JobVersionConflictError(job.getId()!));
        await expect(new CancelJobUseCase(repo).execute(1, job.getId()!)).rejects.toBeInstanceOf(JobVersionConflictError);
        expect(update).toHaveBeenCalledTimes(3); expect((await repo.findById(1, job.getId()!))?.getStatus()).toBe(JobStatus.QUEUED);
    });
    it("propagates unrelated errors without retrying", async () => {
        const job = await repo.create(newJob()); const error = new Error("database unavailable");
        const update = vi.spyOn(repo, "update").mockRejectedValue(error);
        await expect(new CancelJobUseCase(repo).execute(1, job.getId()!)).rejects.toBe(error);
        expect(update).toHaveBeenCalledTimes(1);
    });
});
