import { JobStatus } from "./job-status.js";

// ==================================================
// BASE DOMAIN ERROR
// ==================================================

export abstract class JobDomainError extends Error {
    public abstract readonly code: string;

    protected constructor(message: string) {
        super(message);
        this.name = new.target.name;
    }
}

// ==================================================
// VALIDATION ERRORS
// ==================================================

export class InvalidJobIdError extends JobDomainError {
    public readonly code = "INVALID_JOB_ID";

    constructor() {
        super("The job ID must be a valid UUID.");
    }
}

export class InvalidTenantIdError extends JobDomainError {
    public readonly code = "INVALID_TENANT_ID";

    constructor(tenantId: number) {
        super(`Invalid tenant ID: ${tenantId}. A positive integer is required.`);
    }
}

export class InvalidJobTypeError extends JobDomainError {
    public readonly code = "INVALID_JOB_TYPE";

    constructor() {
        super("Job type must contain between 1 and 100 characters.");
    }
}

export class InvalidJobPayloadError extends JobDomainError {
    public readonly code = "INVALID_JOB_PAYLOAD";

    constructor() {
        super("Job payload must be a valid JSON object.");
    }
}

export class InvalidJobPriorityError extends JobDomainError {
    public readonly code = "INVALID_JOB_PRIORITY";

    constructor(priority: number) {
        super(`Invalid priority: ${priority}. Priority must be an integer between 1 and 10.`);
    }
}

export class InvalidMaxAttemptsError extends JobDomainError {
    public readonly code = "INVALID_MAX_ATTEMPTS";

    constructor(maxAttempts: number) {
        super(`Invalid maximum attempts: ${maxAttempts}. A positive integer is required.`);
    }
}

// ==================================================
// STATE MACHINE ERRORS
// ==================================================

export class InvalidJobStateTransitionError extends JobDomainError {
    public readonly code = "INVALID_JOB_STATE_TRANSITION";

    constructor(
        public readonly currentStatus: JobStatus,
        public readonly targetStatus: JobStatus,
    ) {
        super(
            `Cannot transition job from ${currentStatus} to ${targetStatus}.`
        );
    }
}

// ==================================================
// EXECUTION ERRORS
// ==================================================

export class MaxAttemptsExceededError extends JobDomainError {
    public readonly code = "MAX_ATTEMPTS_EXCEEDED";

    constructor(
        public readonly attemptCount: number,
        public readonly maxAttempts: number,
    ) {
        super(
            `Maximum execution attempts reached: ${attemptCount}/${maxAttempts}.`
        );
    }
}

export class InvalidJobResultError extends JobDomainError {
    public readonly code = "INVALID_JOB_RESULT";

    constructor() {
        super("Job result must contain valid JSON data.");
    }
}

// ==================================================
// RETRY ERRORS
// ==================================================

export class InvalidRetryDateError extends JobDomainError {
    public readonly code = "INVALID_RETRY_DATE";

    constructor() {
        super("The retry date must be valid and later than the scheduling time.");
    }
}

export class RetryNotReadyError extends JobDomainError {
    public readonly code = "RETRY_NOT_READY";

    constructor() {
        super("The job cannot be requeued before its scheduled retry time.");
    }
}

export class InvalidPersistedJobStateError extends JobDomainError {
    public readonly code = "INVALID_PERSISTED_JOB_STATE";

    constructor(reason: string) {
        super(`Invalid persisted job state: ${reason}`);
    }
}

export class InvalidJobOperationError extends JobDomainError {
    public readonly code = "INVALID_JOB_OPERATION";

    constructor(reason: string) {
        super(reason);
    }
}