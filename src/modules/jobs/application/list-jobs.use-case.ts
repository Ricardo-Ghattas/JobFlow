import { JobStatus } from "../domain/job-status.js";
import type { JobRepository } from "../domain/job.repository.js";
import type { ListJobsOptions, ListJobsResult } from "../domain/IRepo.js";
import type { ListJobsInput } from "./IUseCase.js";
import { InvalidApplicationInputError } from "./application.errors.js";
import { validateId, validateLimit, validateJobType } from "./application.validation.js";

export class ListJobsUseCase {
    constructor(private readonly jobRepository: JobRepository) {}

    public async execute(
        tenantId: number,
        input: ListJobsInput = {}
    ): Promise<ListJobsResult> {
        // 1. Validate the authenticated tenant.
        validateId(tenantId, "Tenant ID");

        // 2. Resolve and validate the pagination limit.
        const limit = input.limit === undefined ? 20 : input.limit;
        validateLimit(limit);

        // 3. Build tenant-scoped repository options.
        const options: ListJobsOptions = { tenantId, limit };

        // 4. Validate the optional status filter.
        if (input.status !== undefined) {
            if (!Object.values(JobStatus).includes(input.status)) {
                throw new InvalidApplicationInputError("Invalid job status.");
            }
            options.status = input.status;
        }

        // 5. Validate the optional job type filter.
        if (input.type !== undefined) {
            validateJobType(input.type);
            options.type = input.type;
        }

        // 6. Validate the optional integer cursor.
        if (input.cursor !== undefined) {
            validateId(input.cursor, "Cursor");
            options.cursor = input.cursor;
        }

        // 7. Delegate filtered, cursor-based pagination to the repository.
        return await this.jobRepository.list(options);
    }
}
