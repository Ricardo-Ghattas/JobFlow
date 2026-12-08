import type { CreateJobInput, ListJobsInput } from "../application/IUseCase.js";
import { JobStatus } from "../domain/job-status.js";
import { RequestValidationError } from "./job.http-errors.js";

const MAX_INT = 2_147_483_647;
const JOB_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

function readObject(value: unknown, field: string): Record<string, unknown> {
    if (!isRecord(value)) throw new RequestValidationError(field, "Must be an object.");
    return value;
}

function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            // Do not echo arbitrary client input in error responses.
            throw new RequestValidationError("request", "Contains an unsupported field.");
        }
    }
}

function readInteger(value: unknown, field: string, max: number): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
        throw new RequestValidationError(field, `Must be an integer between 1 and ${max}.`);
    }
    return value;
}

// HTTP path/query parameters arrive as strings. Reject arrays, objects,
// signs, decimals, exponents, whitespace and values outside PostgreSQL Int.
function readIntegerParameter(value: unknown, field: string, max: number): number {
    if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value)) {
        throw new RequestValidationError(field, "Must be a positive decimal integer.");
    }
    return readInteger(Number(value), field, max);
}

function readJobType(value: unknown, normalize: boolean): string {
    if (typeof value !== "string") throw new RequestValidationError("type", "Must be a string.");
    const type = normalize ? value.trim() : value;
    if (type.length > 100 || !JOB_TYPE_PATTERN.test(type)) {
        throw new RequestValidationError("type", "Must be a lowercase job type of 1–100 characters.");
    }
    return type;
}

// JSON.parse may produce Infinity for an enormous exponent. Reject it
// and impose a nesting limit before the domain recursively checks the payload.
function isJson(value: unknown, depth = 0): boolean {
    if (depth > 64) return false;
    if (value === null || typeof value === "string" || typeof value === "boolean") return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) {
        for (const item of value) if (!isJson(item, depth + 1)) return false;
        return true;
    }
    if (!isRecord(value)) return false;
    return Object.values(value).every((item) => isJson(item, depth + 1));
}

export function parseJobId(value: unknown): number {
    return readIntegerParameter(value, "id", MAX_INT);
}

export function parseCreateJobBody(body: unknown): CreateJobInput {
    const input = readObject(body, "body");
    // Never accept tenantId or other server-owned state from the client.
    rejectUnknownKeys(input, ["type", "payload", "priority", "maxAttempts"]);
    const type = readJobType(input.type, true);
    const payload = readObject(input.payload, "payload");
    if (!isJson(payload)) {
        throw new RequestValidationError("payload", "Must contain finite JSON values, nested at most 64 levels.");
    }
    const result: CreateJobInput = { type, payload };
    // Leave defaults to the domain; omit absent optional properties entirely.
    if (input.priority !== undefined) result.priority = readInteger(input.priority, "priority", 10);
    if (input.maxAttempts !== undefined) result.maxAttempts = readInteger(input.maxAttempts, "maxAttempts", MAX_INT);
    return result;
}

export function parseListJobsQuery(query: unknown): ListJobsInput {
    const input = readObject(query, "query");
    rejectUnknownKeys(input, ["status", "type", "limit", "cursor"]);
    const result: ListJobsInput = {};
    if (input.status !== undefined) {
        if (typeof input.status !== "string" || !Object.values(JobStatus).includes(input.status as JobStatus)) {
            throw new RequestValidationError("status", "Unknown job status.");
        }
        result.status = input.status as JobStatus;
    }
    if (input.type !== undefined) result.type = readJobType(input.type, false);
    if (input.limit !== undefined) result.limit = readIntegerParameter(input.limit, "limit", 100);
    if (input.cursor !== undefined) result.cursor = readIntegerParameter(input.cursor, "cursor", MAX_INT);
    return result;
}
