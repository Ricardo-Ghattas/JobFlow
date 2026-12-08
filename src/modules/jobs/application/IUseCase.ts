import type { JobInputSchema } from "../domain/IJob.js";
import type { ListJobsOptions } from "../domain/IRepo.js";

// Tenant identity comes from the authenticated context, not the request body.
export type CreateJobInput = Omit<JobInputSchema, "tenantId">;

// The application supplies a default pagination limit.
export type ListJobsInput = Omit<ListJobsOptions, "tenantId" | "limit"> & {
    limit?: number;
};
