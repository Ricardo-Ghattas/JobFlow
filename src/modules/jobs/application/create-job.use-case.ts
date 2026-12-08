import { Job } from "../domain/job.entity.js";
import type { JobRepository } from "../domain/job.repository.js";
import type { CreateJobInput } from "./IUseCase.js";
import { validateId, validateJobType } from "./application.validation.js";

export class CreateJobUseCase {
    // Depend on the repository abstraction, not Prisma.
    constructor(private readonly jobRepository: JobRepository) {}

    public async execute(tenantId: number, input: CreateJobInput): Promise<Job> {
        // 1. Validate the authenticated tenant identity.
        validateId(tenantId, "Tenant ID");

        // 2. Construct and validate a new domain entity.
        // Set tenantId last so client input cannot override it.
        const job = Job.create({ ...input, tenantId });

        // 3. Validate the job type naming convention.
        validateJobType(job.getType());

        // 4. Persist the job, audit event and outbox event atomically.
        // The repository returns the entity with its generated integer ID.
        return await this.jobRepository.create(job);
    }
}
