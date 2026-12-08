// ======================================
// FILTERING AND PAGINATION
// ======================================

import type { JobStatus } from "./job-status.js";
import type { JsonValue } from "./job-value.js";
import type { Job } from "./job.entity.js";

export interface ListJobsOptions {
    tenantId: number;
    status?: JobStatus;
    type?: string;
    cursor?: number;
    limit: number;
}

export interface ListJobsResult {
    jobs: Job[];
    nextCursor: number | null;
    hasMore: boolean;
}

// ======================================
// JOB EVENT
// ======================================

export interface JobEventInput {
    eventType: string;
    details?: JsonValue;
}
