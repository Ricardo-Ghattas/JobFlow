import type { ErrorRequestHandler, RequestHandler } from "express";
import {
    InvalidApplicationInputError,
    JobNotFoundError,
    JobNotCancellableError,
    JobVersionConflictError,
} from "../application/application.errors.js";

export interface ValidationDetail {
    field: string;
    message: string;
}

// HTTP-specific errors belong in the presentation layer.
export class JobHttpError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
        public readonly details: ValidationDetail[] = []
    ) {
        super(message);
        this.name = new.target.name;
    }
}

export class RequestValidationError extends JobHttpError {
    constructor(field: string, message: string) {
        super(400, "VALIDATION_ERROR", "Request validation failed.", [{ field, message }]);
    }
}

// Register after all application routes to handle unmatched paths.
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
    next(new JobHttpError(404, "NOT_FOUND", "Route not found."));
};

// Register after the routes and notFoundHandler. Unknown failures never
// expose Prisma messages, stack traces, payloads or credentials to clients.
export const jobErrorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) {
        next(error);
        return;
    }

    let response: JobHttpError;
    if (error instanceof JobHttpError) {
        response = error;
    } else if (error instanceof InvalidApplicationInputError) {
        response = new JobHttpError(400, error.code, error.message);
    } else if (error instanceof JobNotFoundError) {
        response = new JobHttpError(404, error.code, error.message);
    } else if (error instanceof JobNotCancellableError || error instanceof JobVersionConflictError) {
        response = new JobHttpError(409, error.code, error.message);
    } else if (typeof error === "object" && error !== null && "type" in error &&
        error.type === "entity.parse.failed") {
        response = new JobHttpError(400, "INVALID_JSON", "Malformed JSON request body.");
    } else if (typeof error === "object" && error !== null && "type" in error &&
        error.type === "entity.too.large") {
        response = new JobHttpError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds the size limit.");
    } else if (typeof error === "object" && error !== null && "type" in error &&
        (error.type === "encoding.unsupported" || error.type === "charset.unsupported")) {
        response = new JobHttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported request encoding.");
    } else {
        // Add structured, redacted internal logging in the observability phase.
        response = new JobHttpError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
    }

    if (response.status === 401) res.setHeader("WWW-Authenticate", "Bearer");
    res.status(response.status).json({
        error: {
            code: response.code,
            message: response.message,
            ...(response.details.length > 0 ? { details: response.details } : {}),
        },
    });
};
