import { JobStatus } from "./job-status.js";
import {
    InvalidJobIdError,
    InvalidPersistedJobStateError,
    InvalidTenantIdError,
    InvalidJobTypeError,
    InvalidJobPayloadError,
    InvalidJobPriorityError,
    InvalidMaxAttemptsError,
    InvalidJobStateTransitionError,
    MaxAttemptsExceededError,
    InvalidJobResultError,
    InvalidRetryDateError,
    RetryNotReadyError,
    InvalidJobOperationError,
} from "./job.errors.js";

import type { JobInputSchema, JobSchema } from "./IJob.js";
import type { JsonValue } from "./job-value.js";

export class Job {

    // 1. Declare immutable properties.
    private readonly id: number | null;
    private readonly tenantId: number;
    private readonly type: string;
    private readonly payload: Record<string, unknown>;
    private readonly priority: number;
    private readonly maxAttempts: number;
    private readonly payloadVersion: number;
    private readonly createdAt: Date;

    // 2. Declare mutable private properties.
    private status: JobStatus;
    private attempts: number;
    private updatedAt: Date;
    private version: number;
    private result: JsonValue | null;
    private errorCode: string | null;
    private errorMessage: string | null;

    private startedAt: Date | null;
    private completedAt: Date | null;
    private nextRetryAt: Date | null;
    private cancelRequestedAt: Date | null;
    // 3. Implement the private constructor.

    private constructor(props: JobSchema) {
        this.id = props.id;
        this.tenantId = props.tenantId;
        this.type = props.type;
        this.payload = structuredClone(props.payload);
        this.priority = props.priority;
        this.maxAttempts = props.maxAttempts;
        this.status = props.status;
        this.attempts = props.attempts;
        this.createdAt = new Date(props.createdAt.getTime());
        this.updatedAt = new Date(props.updatedAt.getTime());
        this.payloadVersion = props.payloadVersion;
        this.version = props.version;

        this.result = structuredClone(props.result);
        this.errorCode = props.errorCode;
        this.errorMessage = props.errorMessage;

        this.startedAt = props.startedAt
            ? new Date(props.startedAt.getTime())
            : null;

        this.completedAt = props.completedAt
            ? new Date(props.completedAt.getTime())
            : null;

        this.nextRetryAt = props.nextRetryAt
            ? new Date(props.nextRetryAt.getTime())
            : null;

        this.cancelRequestedAt = props.cancelRequestedAt
            ? new Date(props.cancelRequestedAt.getTime())
            : null;
    }
    // 4. Implement getters.
    public getId = (): number | null => this.id;
    public getTenantId = (): number => this.tenantId;
    public getType = (): string => this.type;
    public getPayload = (): Record<string, unknown> =>
        structuredClone(this.payload);
    public getPriority = (): number => this.priority;
    public getMaxAttempts = (): number => this.maxAttempts;
    public getStatus = (): JobStatus => this.status;
    public getAttempts = (): number => this.attempts;
    public getCreatedAt = (): Date =>
        new Date(this.createdAt.getTime());
    public getUpdatedAt = (): Date =>
        new Date(this.updatedAt.getTime());
    public getPayloadVersion = (): number =>
        this.payloadVersion;

    public getVersion = (): number =>
        this.version;

    public getResult = (): JsonValue | null =>
        structuredClone(this.result);

    public getErrorCode = (): string | null =>
        this.errorCode;

    public getErrorMessage = (): string | null =>
        this.errorMessage;

    public getStartedAt = (): Date | null =>
        this.startedAt
            ? new Date(this.startedAt.getTime())
            : null;

    public getCompletedAt = (): Date | null =>
        this.completedAt
            ? new Date(this.completedAt.getTime())
            : null;

    public getNextRetryAt = (): Date | null =>
        this.nextRetryAt
            ? new Date(this.nextRetryAt.getTime())
            : null;

    public getCancelRequestedAt = (): Date | null =>
        this.cancelRequestedAt
            ? new Date(this.cancelRequestedAt.getTime())
            : null;



    // ======================================
    // FACTORY METHODS
    // ======================================

    public static create(input: JobInputSchema): Job {

        // 1. Resolve default values.
        const priority = input.priority === undefined
            ? 5
            : input.priority;

        const maxAttempts = input.maxAttempts === undefined
            ? 3
            : input.maxAttempts;

        const MAX_INT = 2_147_483_647;

        // 2. Validate tenant ID.
        if (
            !Number.isInteger(input.tenantId) ||
            input.tenantId < 1 ||
            input.tenantId > MAX_INT
        ) {
            throw new InvalidTenantIdError(input.tenantId);
        }

        // 3. Validate and normalize job type.
        if (typeof input.type !== "string") {
            throw new InvalidJobTypeError();
        }

        const type = input.type.trim();

        if (type.length < 1 || type.length > 100) {
            throw new InvalidJobTypeError();
        }

        // 4. Validate payload.
        if (
            input.payload === null ||
            typeof input.payload !== "object" ||
            Array.isArray(input.payload) ||
            !Job.isJsonValue(input.payload)
        ) {
            throw new InvalidJobPayloadError();
        }

        // 5. Validate priority.
        if (
            !Number.isInteger(priority) ||
            priority < 1 ||
            priority > 10
        ) {
            throw new InvalidJobPriorityError(priority);
        }

        // 6. Validate maximum attempts.
        if (
            !Number.isInteger(maxAttempts) ||
            maxAttempts < 1 ||
            maxAttempts > MAX_INT
        ) {
            throw new InvalidMaxAttemptsError(maxAttempts);
        }

        // 7. Initialize timestamp.
        const now = new Date();

        // 8. Initialize complete job state.
        const props: JobSchema = {
            id: null,
            tenantId: input.tenantId,
            type,
            payload: input.payload,
            priority,
            maxAttempts,
            payloadVersion: 1,

            status: JobStatus.QUEUED,
            attempts: 0,
            version: 0,

            createdAt: now,
            updatedAt: now,

            result: null,
            errorCode: null,
            errorMessage: null,

            startedAt: null,
            completedAt: null,
            nextRetryAt: null,
            cancelRequestedAt: null,
        };

        // 9. Construct and return the entity.
        return new Job(props);
    }

    public static rehydrate(props: JobSchema): Job {

        const MAX_INT = 2_147_483_647;

        // 1. Validate the existing database identifier.
        // A persisted job must already have an ID.
        if (
            props.id === null ||
            !Number.isInteger(props.id) ||
            props.id < 1 ||
            props.id > MAX_INT
        ) {
            throw new InvalidJobIdError();
        }

        // 2. Validate tenant identity.
        if (
            !Number.isInteger(props.tenantId) ||
            props.tenantId < 1 ||
            props.tenantId > MAX_INT
        ) {
            throw new InvalidTenantIdError(props.tenantId);
        }

        // 3. Validate the stored job type without modifying it.
        if (
            typeof props.type !== "string" ||
            props.type.trim().length < 1 ||
            props.type.length > 100 ||
            props.type !== props.type.trim()
        ) {
            throw new InvalidJobTypeError();
        }

        // 4. Validate the persisted JSON payload.
        if (
            props.payload === null ||
            typeof props.payload !== "object" ||
            Array.isArray(props.payload) ||
            !Job.isJsonValue(props.payload)
        ) {
            throw new InvalidJobPayloadError();
        }

        // 5. Validate priority and maximum attempts.
        if (
            !Number.isInteger(props.priority) ||
            props.priority < 1 ||
            props.priority > 10
        ) {
            throw new InvalidJobPriorityError(props.priority);
        }

        if (
            !Number.isInteger(props.maxAttempts) ||
            props.maxAttempts < 1 ||
            props.maxAttempts > MAX_INT
        ) {
            throw new InvalidMaxAttemptsError(props.maxAttempts);
        }

        // 6. Validate the persisted job status.
        if (!Object.values(JobStatus).includes(props.status)) {
            throw new InvalidPersistedJobStateError(
                "Unknown job status."
            );
        }

        // 7. Validate the execution attempt count.
        if (
            !Number.isInteger(props.attempts) ||
            props.attempts < 0 ||
            props.attempts > props.maxAttempts
        ) {
            throw new InvalidPersistedJobStateError(
                "Invalid execution attempt count."
            );
        }

        // 8. Validate concurrency and payload versions.
        if (
            !Number.isInteger(props.version) ||
            props.version < 0 ||
            props.version > MAX_INT
        ) {
            throw new InvalidPersistedJobStateError(
                "Invalid job version."
            );
        }

        if (
            !Number.isInteger(props.payloadVersion) ||
            props.payloadVersion < 1 ||
            props.payloadVersion > MAX_INT
        ) {
            throw new InvalidPersistedJobStateError(
                "Invalid payload version."
            );
        }

        // 9. Validate the stored execution result.
        if (
            props.result !== null &&
            !Job.isJsonValue(props.result)
        ) {
            throw new InvalidPersistedJobStateError(
                "Invalid execution result."
            );
        }

        // 10. Validate required timestamps.
        if (
            !Job.isValidDate(props.createdAt) ||
            !Job.isValidDate(props.updatedAt)
        ) {
            throw new InvalidPersistedJobStateError(
                "Invalid creation or modification timestamp."
            );
        }

        // Validate optional execution timestamps.
        const timestamps = [
            props.startedAt,
            props.completedAt,
            props.nextRetryAt,
            props.cancelRequestedAt,
        ];

        for (const timestamp of timestamps) {
            if (
                timestamp !== null &&
                !Job.isValidDate(timestamp)
            ) {
                throw new InvalidPersistedJobStateError(
                    "Invalid execution timestamp."
                );
            }
        }

        if (props.updatedAt < props.createdAt) {
            throw new InvalidPersistedJobStateError(
                "Modification time cannot precede creation time."
            );
        }

        // 11. Validate terminal states.
        const isTerminal =
            props.status === JobStatus.SUCCEEDED ||
            props.status === JobStatus.FAILED ||
            props.status === JobStatus.CANCELLED;

        if (isTerminal && props.completedAt === null) {
            throw new InvalidPersistedJobStateError(
                "A terminal job must have a completion timestamp."
            );
        }

        if (!isTerminal && props.completedAt !== null) {
            throw new InvalidPersistedJobStateError(
                "A non-terminal job cannot have a completion timestamp."
            );
        }

        // 12. Validate execution history.
        if (
            props.status === JobStatus.RUNNING ||
            props.status === JobStatus.RETRY_WAIT ||
            props.status === JobStatus.SUCCEEDED ||
            props.status === JobStatus.FAILED
        ) {
            if (props.attempts === 0 || props.startedAt === null) {
                throw new InvalidPersistedJobStateError(
                    "An executed job must have an execution attempt and start time."
                );
            }
        }

        // 13. Validate retry state.
        if (props.status === JobStatus.RETRY_WAIT) {
            if (props.nextRetryAt === null) {
                throw new InvalidPersistedJobStateError(
                    "A retrying job must have a scheduled retry timestamp."
                );
            }

            if (props.attempts >= props.maxAttempts) {
                throw new InvalidPersistedJobStateError(
                    "A retrying job must have remaining attempts."
                );
            }
        } else if (props.nextRetryAt !== null) {
            throw new InvalidPersistedJobStateError(
                "Only jobs waiting for a retry can have a retry timestamp."
            );
        }

        // 14. Reconstruct the existing entity.
        // The constructor already handles defensive copying.
        return new Job(props);
    }

    // ======================================
    // EXECUTION METHODS
    // ======================================

    public start(now: Date = new Date()): void {
        // Validate transition.
        this.ensureTransition(JobStatus.RUNNING);

        // Check remaining attempts.
        if (this.attempts >= this.maxAttempts) {
            throw new MaxAttemptsExceededError(this.attempts, this.maxAttempts);
        }

        // Do not start a job with a pending cancellation request.
        if (this.cancelRequestedAt !== null) {
            throw new InvalidJobOperationError(
                "Cannot start a job with a pending cancellation request."
            );
        }

        this.validateModification(now);

        // Increment attempt count only when execution begins.
        this.attempts++;

        // Update status and preserve the first execution timestamp.
        this.status = JobStatus.RUNNING;
        if (this.startedAt === null) {
            this.startedAt = new Date(now.getTime());
        }

        this.markModified(now);
    }

    public succeed(result: unknown, now: Date = new Date()): void {
        // Validate transition.
        this.ensureTransition(JobStatus.SUCCEEDED);

        // Validate result.
        if (!Job.isJsonValue(result)) {
            throw new InvalidJobResultError();
        }

        this.validateModification(now);

        // Store a defensive copy and clear previous errors and retry data.
        this.result = structuredClone(result as JsonValue);
        this.errorCode = null;
        this.errorMessage = null;
        this.nextRetryAt = null;

        // Update status and timestamps.
        this.status = JobStatus.SUCCEEDED;
        this.completedAt = new Date(now.getTime());
        this.markModified(now);
    }

    public fail(
        errorCode: string,
        errorMessage: string,
        now: Date = new Date()
    ): void {
        // Validate transition.
        this.ensureTransition(JobStatus.FAILED);
        this.validateModification(now);

        // Store error information and clear result and retry data.
        this.errorCode = errorCode;
        this.errorMessage = errorMessage;
        this.result = null;
        this.nextRetryAt = null;

        // Update status and timestamps.
        this.status = JobStatus.FAILED;
        this.completedAt = new Date(now.getTime());
        this.markModified(now);
    }

    // ======================================
    // CANCELLATION METHODS
    // ======================================

    public cancel(now: Date = new Date()): void {
        // Repeated cancellation of an already cancelled job is a no-op.
        if (this.status === JobStatus.CANCELLED) {
            return;
        }

        // Running jobs require cooperative cancellation by the worker.
        if (this.status === JobStatus.RUNNING) {
            if (this.cancelRequestedAt !== null) {
                return;
            }

            this.validateModification(now);
            this.cancelRequestedAt = new Date(now.getTime());
            this.markModified(now);
            return;
        }

        // Only QUEUED and RETRY_WAIT jobs may be cancelled immediately.
        this.ensureTransition(JobStatus.CANCELLED);
        this.validateModification(now);

        // Cancel immediately and clear the pending retry.
        this.status = JobStatus.CANCELLED;
        this.cancelRequestedAt = new Date(now.getTime());
        this.completedAt = new Date(now.getTime());
        this.nextRetryAt = null;
        this.markModified(now);
    }

    public confirmCancellation(now: Date = new Date()): void {
        // Repeated confirmations are idempotent.
        if (this.status === JobStatus.CANCELLED) {
            return;
        }

        // Verify current status and the pending cancellation request.
        if (this.status !== JobStatus.RUNNING) {
            throw new InvalidJobOperationError(
                "Only running jobs can confirm cancellation."
            );
        }

        if (this.cancelRequestedAt === null) {
            throw new InvalidJobOperationError(
                "Cancellation has not been requested."
            );
        }

        this.ensureTransition(JobStatus.CANCELLED);
        this.validateModification(now);

        // The application/worker must guarantee execution has stopped.
        // The domain entity cannot stop an executing process itself.
        this.status = JobStatus.CANCELLED;
        this.completedAt = new Date(now.getTime());
        this.nextRetryAt = null;
        this.markModified(now);
    }

    // ======================================
    // RETRY METHODS
    // ======================================

    public scheduleRetry(
        retryAt: Date,
        errorCode: string,
        errorMessage: string,
        now: Date = new Date()
    ): void {
        // Validate transition.
        this.ensureTransition(JobStatus.RETRY_WAIT);

        // Check remaining attempts.
        if (this.attempts >= this.maxAttempts) {
            throw new MaxAttemptsExceededError(this.attempts, this.maxAttempts);
        }

        if (this.cancelRequestedAt !== null) {
            throw new InvalidJobOperationError(
                "Cannot retry a job with a pending cancellation request."
            );
        }

        this.validateModification(now);

        // Validate retry date: it must be later than the scheduling time.
        if (!Job.isValidDate(retryAt) || retryAt.getTime() <= now.getTime()) {
            throw new InvalidRetryDateError();
        }

        // Store retry information and clear the previous result.
        this.errorCode = errorCode;
        this.errorMessage = errorMessage;
        this.result = null;
        this.nextRetryAt = new Date(retryAt.getTime());

        // Update status and timestamps.
        this.status = JobStatus.RETRY_WAIT;
        this.markModified(now);
    }

    public requeue(now: Date = new Date()): void {
        // Validate transition.
        this.ensureTransition(JobStatus.QUEUED);
        this.validateModification(now);

        // Check that the scheduled retry exists and is due.
        if (this.nextRetryAt === null) {
            throw new InvalidJobOperationError(
                "The job does not have a scheduled retry."
            );
        }

        if (now.getTime() < this.nextRetryAt.getTime()) {
            throw new RetryNotReadyError();
        }

        // Check remaining attempts and cancellation.
        if (this.attempts >= this.maxAttempts) {
            throw new MaxAttemptsExceededError(this.attempts, this.maxAttempts);
        }

        if (this.cancelRequestedAt !== null) {
            throw new InvalidJobOperationError(
                "Cannot requeue a job with a pending cancellation request."
            );
        }

        // Clear retry date and update status and timestamps.
        this.nextRetryAt = null;
        this.status = JobStatus.QUEUED;
        this.markModified(now);
    }

    // ======================================
    // QUERY METHODS
    // ======================================

    public canRetry(): boolean {
        // Check status, remaining attempts and cancellation request.
        return (
            (this.status === JobStatus.RUNNING ||
                this.status === JobStatus.RETRY_WAIT) &&
            this.attempts < this.maxAttempts &&
            this.cancelRequestedAt === null
        );
    }

    public isTerminal(): boolean {
        // Terminal states cannot transition to another state.
        return (
            this.status === JobStatus.SUCCEEDED ||
            this.status === JobStatus.FAILED ||
            this.status === JobStatus.CANCELLED
        );
    }

    // ======================================
    // PRIVATE HELPERS
    // ======================================

    private ensureTransition(targetStatus: JobStatus): void {
        // Determine allowed transitions.
        const allowedTransitions: Record<JobStatus, readonly JobStatus[]> = {
            [JobStatus.QUEUED]: [JobStatus.RUNNING, JobStatus.CANCELLED],
            [JobStatus.RUNNING]: [
                JobStatus.SUCCEEDED,
                JobStatus.FAILED,
                JobStatus.RETRY_WAIT,
                JobStatus.CANCELLED,
            ],
            [JobStatus.RETRY_WAIT]: [JobStatus.QUEUED, JobStatus.CANCELLED],
            [JobStatus.SUCCEEDED]: [],
            [JobStatus.FAILED]: [],
            [JobStatus.CANCELLED]: [],
        };

        // Reject invalid transitions before changing state.
        if (!allowedTransitions[this.status].includes(targetStatus)) {
            throw new InvalidJobStateTransitionError(this.status, targetStatus);
        }
    }

    private validateModification(now: Date): void {
        // Reject invalid timestamps and timestamps preceding the last update.
        if (!Job.isValidDate(now)) {
            throw new InvalidJobOperationError("Modification timestamp is invalid.");
        }

        if (now.getTime() < this.updatedAt.getTime()) {
            throw new InvalidJobOperationError(
                "Modification time cannot precede the last update."
            );
        }

        // Prevent overflow of the PostgreSQL integer version column.
        if (this.version >= 2_147_483_647) {
            throw new InvalidJobOperationError("Maximum job version has been reached.");
        }
    }

    private markModified(now: Date): void {
        // Update modification time using a defensive copy.
        this.updatedAt = new Date(now.getTime());

        // Increment version for optimistic concurrency control.
        this.version++;
    }

    private static isJsonValue(
        value: unknown,
        ancestors = new WeakSet<object>()
    ): boolean {

        // Valid JSON primitive values.
        if (
            value === null ||
            typeof value === "string" ||
            typeof value === "boolean"
        ) {
            return true;
        }

        // JSON numbers must be finite.
        if (typeof value === "number") {
            return Number.isFinite(value);
        }

        // Reject undefined, functions, symbols and BigInt.
        if (typeof value !== "object") {
            return false;
        }

        // Detect circular references.
        if (ancestors.has(value)) {
            return false;
        }

        ancestors.add(value);

        try {
            // Validate array elements recursively.
            if (Array.isArray(value)) {
                for (const item of value) {
                    if (!Job.isJsonValue(item, ancestors)) {
                        return false;
                    }
                }

                return true;
            }

            // Only accept plain objects.
            const prototype = Object.getPrototypeOf(value);

            if (
                prototype !== Object.prototype &&
                prototype !== null
            ) {
                return false;
            }

            // Reject symbol properties.
            if (Object.getOwnPropertySymbols(value).length > 0) {
                return false;
            }

            // Validate object values recursively.
            return Object.values(value).every(
                item => Job.isJsonValue(item, ancestors)
            );

        } finally {
            ancestors.delete(value);
        }
    }


    private static isValidDate(value: unknown): value is Date {
        return (
            value instanceof Date &&
            Number.isFinite(value.getTime())
        );
    }

}
