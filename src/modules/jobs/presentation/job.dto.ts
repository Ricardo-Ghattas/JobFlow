import type { Job } from "../domain/job.entity.js";
import type { ListJobsResult } from "../domain/IRepo.js";
import { JobStatus } from "../domain/job-status.js";

// Public response contract. Never serialize the domain entity directly:
// TypeScript private properties are not automatically hidden at runtime.
export interface JobDto {
    id: number;
    type: string;
    status: JobStatus;
    priority: number;
    attemptCount: number;
    createdAt: string;
    updatedAt: string;
    startedAt: string | null;
    completedAt: string | null;
    nextRetryAt: string | null;
    cancelRequestedAt: string | null;
    // Worker-produced, sanitized result metadata will be introduced later.
    result: null;
    error: { code: string; message: string } | null;
}

export interface JobListDto {
    items: JobDto[];
    nextCursor: number | null;
}

function iso(date: Date | null): string | null {
    return date === null ? null : date.toISOString();
}

export function toJobDto(job: Job): JobDto {
    const id = job.getId();
    if (id === null) throw new Error("Cannot expose an unpersisted job.");
    const status = job.getStatus();
    return {
        id,
        type: job.getType(),
        status,
        priority: job.getPriority(),
        attemptCount: job.getAttempts(),
        createdAt: job.getCreatedAt().toISOString(),
        updatedAt: job.getUpdatedAt().toISOString(),
        startedAt: iso(job.getStartedAt()),
        completedAt: iso(job.getCompletedAt()),
        nextRetryAt: iso(job.getNextRetryAt()),
        cancelRequestedAt: iso(job.getCancelRequestedAt()),
        // Do not expose the raw result, payload, errorCode or errorMessage.
        result: null,
        error: status === JobStatus.FAILED
            ? { code: "HANDLER_FAILED", message: "The job failed." }
            : null,
    };
}

export function toJobListDto(result: ListJobsResult): JobListDto {
    return { items: result.jobs.map(toJobDto), nextCursor: result.nextCursor };
}
