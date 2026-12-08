import { Prisma, type jobs } from "../../../generated/prisma/client.js";
import { Job } from "../domain/job.entity.js";
import { JobStatus } from "../domain/job-status.js";
import type { JsonValue } from "../domain/job-value.js";

// Maps database records to domain entities and vice versa.
// Prisma-specific types and field names stay in infrastructure.
export class JobMapper {
    public static toDomain(row: jobs): Job {
        // The domain expects the payload to be a JSON object.
        if (row.payload === null || typeof row.payload !== "object" ||
            Array.isArray(row.payload)) {
            throw new Error(`Invalid stored payload for job ${row.id}.`);
        }

        // Rehydrate validates all persisted domain invariants.
        return Job.rehydrate({
            id: row.id,
            tenantId: row.tenant_id,
            type: row.type,
            payload: row.payload,
            payloadVersion: row.payload_version,
            status: row.status as JobStatus,
            priority: row.priority,
            attempts: row.attempt_count,
            maxAttempts: row.max_attempts,
            version: row.version,
            result: row.result as JsonValue | null,
            errorCode: row.error_code,
            errorMessage: row.error_message,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            startedAt: row.started_at,
            completedAt: row.completed_at,
            nextRetryAt: row.next_retry_at,
            cancelRequestedAt: row.cancel_requested_at,
        });
    }

    public static toCreate(job: Job): Prisma.jobsUncheckedCreateInput {
        // PostgreSQL assigns the integer ID. Do not include id or public_id.
        return {
            tenant_id: job.getTenantId(),
            type: job.getType(),
            // Job.create() already validates the JSON object.
            payload: job.getPayload() as Prisma.InputJsonObject,
            payload_version: job.getPayloadVersion(),
            priority: job.getPriority(),
            max_attempts: job.getMaxAttempts(),
            created_at: job.getCreatedAt(),
            ...JobMapper.mutableFields(job),
        };
    }

    public static toUpdate(job: Job): Prisma.jobsUpdateManyMutationInput {
        // Never overwrite identity, tenant, payload or creation attributes.
        return JobMapper.mutableFields(job);
    }

    private static mutableFields(job: Job) {
        const result = job.getResult();

        return {
            status: job.getStatus(),
            attempt_count: job.getAttempts(),
            version: job.getVersion(),
            // Distinguish a successful JSON null from an absent result.
            result: result === null
                ? (job.getStatus() === JobStatus.SUCCEEDED
                    ? Prisma.JsonNull : Prisma.DbNull)
                : result as Prisma.InputJsonValue,
            error_code: job.getErrorCode(),
            error_message: job.getErrorMessage(),
            updated_at: job.getUpdatedAt(),
            started_at: job.getStartedAt(),
            completed_at: job.getCompletedAt(),
            next_retry_at: job.getNextRetryAt(),
            cancel_requested_at: job.getCancelRequestedAt(),
        };
    }
}
