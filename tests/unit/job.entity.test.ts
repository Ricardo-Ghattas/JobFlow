import { describe, expect, it } from "vitest";
import { Job } from "../../src/modules/jobs/domain/job.entity.js";
import { JobStatus } from "../../src/modules/jobs/domain/job-status.js";
import type { JobInputSchema } from "../../src/modules/jobs/domain/IJob.js";
import { InvalidTenantIdError, InvalidJobIdError, InvalidJobTypeError,
    InvalidJobPayloadError, InvalidJobPriorityError, InvalidMaxAttemptsError,
    InvalidPersistedJobStateError, InvalidJobStateTransitionError,
    InvalidJobResultError, InvalidJobOperationError, InvalidRetryDateError,
    RetryNotReadyError, MaxAttemptsExceededError } from "../../src/modules/jobs/domain/job.errors.js";
import { newJob, snapshot } from "../helpers/jobs.fixture.js";

const input = (): JobInputSchema => ({ tenantId: 1, type: "generate_report", payload: { nested: { value: 1 } } });
// Explicit timestamps keep lifecycle tests deterministic without sleeping.
const later = (job: Job, ms = 1000) => new Date(job.getUpdatedAt().getTime() + ms);

describe("Job.create", () => {
    it("initializes a new job with defaults and no database ID", () => {
        const job = Job.create(input());
        expect(snapshot(job)).toMatchObject({ id: null, tenantId: 1, status: JobStatus.QUEUED,
            priority: 5, maxAttempts: 3, attempts: 0, version: 0, payloadVersion: 1,
            result: null, errorCode: null, errorMessage: null, startedAt: null,
            completedAt: null, nextRetryAt: null, cancelRequestedAt: null });
        expect(job.getUpdatedAt()).toEqual(job.getCreatedAt());
    });
    it("normalizes the type and preserves explicit options", () => {
        const job = Job.create({ ...input(), type: " generate_report ", priority: 10, maxAttempts: 1 });
        expect(job.getType()).toBe("generate_report");
        expect(job.getPriority()).toBe(10);
        expect(job.getMaxAttempts()).toBe(1);
    });
    it.each([0, -1, 1.5, NaN, Infinity, 2_147_483_648])("rejects tenant ID %s", (tenantId) => {
        expect(() => Job.create({ ...input(), tenantId })).toThrow(InvalidTenantIdError);
    });
    it.each(["", "   ", "a".repeat(101)])("rejects invalid type %s", (type) => {
        expect(() => Job.create({ ...input(), type })).toThrow(InvalidJobTypeError);
    });
    it.each([0, 11, 2.5, NaN])("rejects invalid priority %s", (priority) => {
        expect(() => Job.create({ ...input(), priority })).toThrow(InvalidJobPriorityError);
    });
    it.each([0, -1, 1.5, 2_147_483_648])("rejects maxAttempts %s", (maxAttempts) => {
        expect(() => Job.create({ ...input(), maxAttempts })).toThrow(InvalidMaxAttemptsError);
    });
    it.each([null, [], { x: undefined }, { x: Infinity }, { x: new Date() }, { x: 1n }].map(payload => ({ payload })))("rejects non-JSON payload $payload", ({ payload }) => {
        expect(() => Job.create({ ...input(), payload: payload as JobInputSchema["payload"] })).toThrow(InvalidJobPayloadError);
    });
    it("rejects circular payloads", () => {
        const payload: Record<string, unknown> = {};
        payload.self = payload;
        expect(() => Job.create({ ...input(), payload })).toThrow(InvalidJobPayloadError);
    });
    it("defensively copies payloads and dates", () => {
        const payload = { nested: { value: 1 } };
        const job = Job.create({ ...input(), payload });
        payload.nested.value = 2;
        (job.getPayload().nested as { value: number }).value = 3;
        const created = job.getCreatedAt().getTime();
        job.getCreatedAt().setTime(0);
        expect(job.getPayload()).toEqual({ nested: { value: 1 } });
        expect(job.getCreatedAt().getTime()).toBe(created);
    });
});

describe("Job.rehydrate", () => {
    it("preserves persisted running state, identity, version and timestamps", () => {
        const job = newJob(); job.start(later(job));
        const props = snapshot(job, 42);
        const restored = Job.rehydrate(props);
        expect(snapshot(restored)).toEqual(props);
        props.updatedAt.setTime(0);
        expect(restored.getUpdatedAt().getTime()).not.toBe(0);
    });
    it.each([null, 0, -1, 1.5, 2_147_483_648])("rejects persisted ID %s", (id) => {
        expect(() => Job.rehydrate({ ...snapshot(newJob(), 42), id })).toThrow(InvalidJobIdError);
    });
    it("rejects inconsistent status, attempts, version and dates", () => {
        const props = snapshot(newJob(), 42);
        for (const invalid of [
            { ...props, status: JobStatus.RUNNING }, { ...props, status: JobStatus.SUCCEEDED },
            { ...props, attempts: 4 }, { ...props, version: -1 },
            { ...props, updatedAt: new Date(NaN) },
            { ...props, nextRetryAt: new Date() },
        ]) expect(() => Job.rehydrate(invalid)).toThrow(InvalidPersistedJobStateError);
    });
});

describe("Job execution and retries", () => {
    it("starts and succeeds, incrementing attempts only on start", () => {
        const job = newJob(); const start = later(job); job.start(start);
        expect(job.getStatus()).toBe(JobStatus.RUNNING);
        expect(job.getAttempts()).toBe(1); expect(job.getVersion()).toBe(1);
        const result = { output: [1] }; job.succeed(result, later(job)); result.output.push(2);
        expect(job.getResult()).toEqual({ output: [1] });
        expect(job.getStartedAt()).toEqual(start); expect(job.getCompletedAt()).not.toBeNull();
        expect(job.getVersion()).toBe(2); expect(job.getAttempts()).toBe(1); expect(job.isTerminal()).toBe(true);
        expect(() => job.start(later(job))).toThrow(InvalidJobStateTransitionError);
    });
    it("permanently fails with error information", () => {
        const job = newJob(); job.start(later(job)); job.fail("FAILED", "failure", later(job));
        expect(snapshot(job)).toMatchObject({ status: JobStatus.FAILED, errorCode: "FAILED", errorMessage: "failure", version: 2 });
        expect(job.isTerminal()).toBe(true); expect(job.canRetry()).toBe(false);
    });
    it("rejects illegal transitions and invalid result without mutation", () => {
        const job = newJob(); const initial = snapshot(job);
        expect(() => job.succeed({}, later(job))).toThrow(InvalidJobStateTransitionError);
        expect(snapshot(job)).toEqual(initial);
        job.start(later(job)); const running = snapshot(job);
        expect(() => job.succeed({ invalid: undefined }, later(job))).toThrow(InvalidJobResultError);
        expect(() => job.start(later(job))).toThrow(InvalidJobStateTransitionError);
        expect(snapshot(job)).toEqual(running);
    });
    it("schedules a retry, rejects premature requeue and starts the second attempt", () => {
        const job = newJob(); const started = later(job); job.start(started);
        const now = later(job); const due = new Date(now.getTime() + 1000);
        job.scheduleRetry(due, "TEMPORARY", "retry", now);
        expect(job.getStatus()).toBe(JobStatus.RETRY_WAIT); expect(job.canRetry()).toBe(true);
        const waiting = snapshot(job);
        expect(() => job.requeue(now)).toThrow(RetryNotReadyError);
        expect(snapshot(job)).toEqual(waiting);
        job.requeue(due); expect(job.getStatus()).toBe(JobStatus.QUEUED);
        expect(job.getNextRetryAt()).toBeNull(); expect(job.getAttempts()).toBe(1);
        job.start(later(job)); expect(job.getAttempts()).toBe(2);
        expect(job.getStartedAt()).toEqual(started); expect(job.getVersion()).toBe(4);
        job.succeed(null, later(job)); expect(job.getErrorCode()).toBeNull();
    });
    it("rejects invalid retry dates and exhausted attempts", () => {
        const job = newJob(); job.start(later(job)); const now = later(job);
        expect(() => job.scheduleRetry(now, "E", "error", now)).toThrow(InvalidRetryDateError);
        const last = newJob(1, 1); last.start(later(last));
        expect(last.canRetry()).toBe(false);
        expect(() => last.scheduleRetry(later(last, 2000), "E", "error", later(last))).toThrow(MaxAttemptsExceededError);
    });
    it("rejects backward timestamps and version overflow before mutation", () => {
        const job = newJob(); const initial = snapshot(job);
        expect(() => job.start(new Date(0))).toThrow(InvalidJobOperationError);
        expect(snapshot(job)).toEqual(initial);
        const exhausted = Job.rehydrate({ ...snapshot(job, 1), version: 2_147_483_647 });
        expect(() => exhausted.start(later(exhausted))).toThrow(InvalidJobOperationError);
        expect(exhausted.getStatus()).toBe(JobStatus.QUEUED);
    });
});

describe("Job cancellation", () => {
    it("immediately cancels queued jobs and repeated cancellation is a no-op", () => {
        const job = newJob(); job.cancel(later(job)); const cancelled = snapshot(job);
        expect(job.getStatus()).toBe(JobStatus.CANCELLED); expect(job.isTerminal()).toBe(true);
        expect(job.getCompletedAt()).toEqual(job.getCancelRequestedAt());
        job.cancel(later(job)); expect(snapshot(job)).toEqual(cancelled);
    });
    it("cancels jobs waiting for retry", () => {
        const job = newJob(); job.start(later(job));
        job.scheduleRetry(later(job, 2000), "E", "error", later(job)); job.cancel(later(job));
        expect(job.getStatus()).toBe(JobStatus.CANCELLED); expect(job.getNextRetryAt()).toBeNull();
    });
    it("requests running cancellation and waits for confirmation", () => {
        const job = newJob(); job.start(later(job));
        expect(() => job.confirmCancellation(later(job))).toThrow(InvalidJobOperationError);
        job.cancel(later(job)); expect(job.getStatus()).toBe(JobStatus.RUNNING);
        expect(job.getCompletedAt()).toBeNull(); expect(job.canRetry()).toBe(false);
        const version = job.getVersion(); job.cancel(later(job)); expect(job.getVersion()).toBe(version);
        expect(() => job.scheduleRetry(later(job, 2000), "E", "error", later(job))).toThrow(InvalidJobOperationError);
        job.confirmCancellation(later(job)); expect(job.getStatus()).toBe(JobStatus.CANCELLED);
        expect(job.getVersion()).toBe(version + 1);
    });
});
