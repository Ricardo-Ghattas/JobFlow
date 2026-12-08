import type { JobStatus } from "./job-status.js";
import type { JsonValue } from "./job-value.js";

export interface JobInputSchema {
    tenantId: number;
    type: string;
    payload: Record<string, unknown>;
    priority?: number;
    maxAttempts?: number;
}

export interface JobSchema {
    id: number | null;
    tenantId: number;
    type: string;
    payload: Record<string, unknown>;
    priority: number;
    maxAttempts: number;
    status: JobStatus;
    attempts: number;
    createdAt: Date;
    updatedAt: Date;
    payloadVersion: number;
    version: number;
    result: JsonValue | null;
    errorCode: string | null;
    errorMessage: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
    nextRetryAt: Date | null;
    cancelRequestedAt: Date | null;
}