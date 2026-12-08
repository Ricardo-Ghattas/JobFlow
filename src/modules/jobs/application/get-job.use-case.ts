import type { Job } from "../domain/job.entity.js";
import type { JobRepository } from "../domain/job.repository.js";
import { JobNotFoundError } from "./application.errors.js";
import { validateId } from "./application.validation.js";

export class GetJobUseCase {
    constructor(private readonly jobRepository: JobRepository) {}

    public async execute(tenantId: number, jobId: number): Promise<Job> {
        // 1. Validate both identifiers.
        validateId(tenantId, "Tenant ID");
        validateId(jobId, "Job ID");

        // 2. Retrieve the job within the authenticated tenant's scope.
        const job = await this.jobRepository.findById(tenantId, jobId);

        // 3. Do not distinguish nonexistent jobs from another tenant's jobs.
        if (job === null) {
            throw new JobNotFoundError(jobId);
        }

        // 4. Return the reconstructed domain entity.
        return job;
    }
}
