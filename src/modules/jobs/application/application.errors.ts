// Application errors are independent of HTTP and database technologies.
export abstract class JobApplicationError extends Error {
    public abstract readonly code: string;

    constructor(message: string) {
        super(message);
        this.name = new.target.name;
    }
}

export class InvalidApplicationInputError extends JobApplicationError {
    public readonly code = "VALIDATION_ERROR";

    constructor(message: string) {
        super(message);
    }
}

export class JobNotFoundError extends JobApplicationError {
    public readonly code = "JOB_NOT_FOUND";

    constructor(jobId: number) {
        super(`Job with ID ${jobId} was not found.`);
    }
}

export class JobNotCancellableError extends JobApplicationError {
    public readonly code = "JOB_NOT_CANCELLABLE";

    constructor(jobId: number, status: string) {
        super(`Job ${jobId} cannot be cancelled in status ${status}.`);
    }
}

// The repository must throw this when an atomic version comparison fails.
export class JobVersionConflictError extends JobApplicationError {
    public readonly code = "JOB_VERSION_CONFLICT";

    constructor(jobId: number) {
        super(`Job ${jobId} was modified by another operation.`);
    }
}
