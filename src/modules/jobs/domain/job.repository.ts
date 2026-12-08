import type { Job } from "./job.entity.js";
import type { JobStatus } from "./job-status.js";
import type { JobEventInput, ListJobsOptions, ListJobsResult } from "./IRepo.js";


// ======================================
// REPOSITORY CONTRACT
// ======================================

export interface JobRepository {

    // Persist a new job and return the entity
    // containing the database-generated ID.
    // Create the initial audit and outbox events
    // within the same database transaction.
    create(job: Job): Promise<Job>;

    // Retrieve a job belonging to a specific tenant.
    // Return null if the job does not exist.
    findById(
        tenantId: number,
        jobId: number
    ): Promise<Job | null>;

    // Retrieve jobs with filtering and pagination.
    list(
        options: ListJobsOptions
    ): Promise<ListJobsResult>;

    // Persist changes made through domain methods.
    // Use expectedVersion for optimistic concurrency.
    // Persist the corresponding audit event atomically.
    update(
        job: Job,
        expectedVersion: number,
        event: JobEventInput
    ): Promise<Job>;

    // Check whether a job exists for a specific tenant.
    exists(
        tenantId: number,
        jobId: number
    ): Promise<boolean>;

    // Count jobs belonging to a tenant,
    // optionally filtered by status.
    count(
        tenantId: number,
        status?: JobStatus
    ): Promise<number>;
}