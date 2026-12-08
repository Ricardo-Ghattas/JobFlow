import type { Job } from "../domain/job.entity.js";
import { JobStatus } from "../domain/job-status.js";
import type { JobRepository } from "../domain/job.repository.js";
import {
    JobNotFoundError,
    JobNotCancellableError,
    JobVersionConflictError,
} from "./application.errors.js";
import { validateId } from "./application.validation.js";

export class CancelJobUseCase {
    // Bound retries when another operation modifies the same job.
    private static readonly MAX_UPDATE_ATTEMPTS = 3;

    constructor(private readonly jobRepository: JobRepository) {}

    public async execute(tenantId: number, jobId: number): Promise<Job> {
        // 1. Validate both identifiers.
        validateId(tenantId, "Tenant ID");
        validateId(jobId, "Job ID");

        // 2. Reload and retry if the optimistic version check fails.
        for (let attempt = 0; attempt < CancelJobUseCase.MAX_UPDATE_ATTEMPTS; attempt++) {
            const job = await this.jobRepository.findById(tenantId, jobId);

            // 3. Ensure the job exists within the authenticated tenant.
            if (job === null) {
                throw new JobNotFoundError(jobId);
            }

            const previousStatus = job.getStatus();

            // 4. Make repeated cancellation idempotent.
            if (previousStatus === JobStatus.CANCELLED) {
                return job;
            }

            // 5. Reject other terminal jobs. Running jobs require worker
            // support for cooperative cancellation in Milestone 2.
            if (job.isTerminal() || previousStatus === JobStatus.RUNNING) {
                throw new JobNotCancellableError(jobId, previousStatus);
            }

            // 6. Capture the persisted version before the entity mutates.
            const expectedVersion = job.getVersion();
            job.cancel();

            // 7. Skip persistence when nothing has changed.
            if (job.getVersion() === expectedVersion) {
                return job;
            }

            try {
                // 8. Persist the new state and audit event atomically.
                return await this.jobRepository.update(job, expectedVersion, {
                    eventType: "JOB_CANCELLED",
                    details: {
                        previousStatus,
                        newStatus: job.getStatus(),
                    },
                });
            } catch (error) {
                // 9. Retry version conflicts only; propagate other failures.
                if (!(error instanceof JobVersionConflictError)) {
                    throw error;
                }
            }
        }

        // 10. Report the conflict after all retry attempts are exhausted.
        throw new JobVersionConflictError(jobId);
    }
}
