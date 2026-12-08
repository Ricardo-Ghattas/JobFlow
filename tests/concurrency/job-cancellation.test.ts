import { expect, it } from "vitest";
import { CancelJobUseCase } from "../../src/modules/jobs/application/cancel-job.use-case.js";
import { JobStatus } from "../../src/modules/jobs/domain/job-status.js";
import { MemoryJobRepository, newJob } from "../helpers/jobs.fixture.js";

it("concurrent cancellations commit only one status change and audit event", async () => {
    const repository = new MemoryJobRepository();
    const job = await repository.create(newJob());
    const cancel = new CancelJobUseCase(repository);
    const results = await Promise.all([
        cancel.execute(1, job.getId()!),
        cancel.execute(1, job.getId()!),
    ]);

    for (const result of results) {
        expect(result.getStatus()).toBe(JobStatus.CANCELLED);
        expect(result.getVersion()).toBe(job.getVersion() + 1);
    }
    expect(repository.events).toHaveLength(2);
});
