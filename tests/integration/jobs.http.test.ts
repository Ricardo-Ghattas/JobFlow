import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { RequestHandler } from "express";
import { createApp } from "../../src/app.js";
import { JobHttpError } from "../../src/modules/jobs/presentation/job.http-errors.js";
import { MemoryJobRepository, newJob } from "../helpers/jobs.fixture.js";

let server: Server | undefined;
let url: string;
let repo: MemoryJobRepository;

// TEST ONLY: fixed fake credentials, never import into the production app.
const authenticate: RequestHandler = (req, res, next) => {
    const tenantId = ({ "Bearer test-a": 1, "Bearer test-b": 2 } as Record<string, number>)[req.get("Authorization") ?? ""];
    if (typeof tenantId !== "number") {
        next(new JobHttpError(401, "UNAUTHORIZED", "Authentication required."));
        return;
    }
    res.locals.auth = { tenantId };
    next();
};

beforeEach(async () => {
    repo = new MemoryJobRepository();
    const app = createApp(repo, authenticate, async () => true);
    server = await new Promise<Server>((resolve, reject) => {
        const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
        listener.once("error", reject);
    });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
    const listener = server;
    server = undefined;
    if (listener) {
        await new Promise<void>((resolve, reject) => {
            listener.close(error => error ? reject(error) : resolve());
            listener.closeAllConnections();
        });
    }
});

function request(path: string, init: RequestInit = {}, token: string | null = "test-a") {
    const headers = new Headers(init.headers);
    if (token !== null) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${url}${path}`, { ...init, headers });
}
function submit(body: unknown, token: string | null = "test-a") {
    return request("/v1/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, token);
}
const valid = { type: "generate_report", payload: { confidential: "private-value" } };

describe("Jobs HTTP API (real Express, in-memory repository)", () => {
    it("exposes liveness and readiness", async () => {
        expect(await (await request("/health", {}, null)).json()).toEqual({ status: "ok" });
        expect(await (await request("/health/ready", {}, null)).json()).toEqual({ status: "ready" });
    });
    it("requires authentication before submission or retrieval", async () => {
        const response = await submit(valid, null);
        expect(response.status).toBe(401);
        expect((await request("/v1/jobs", {}, null)).status).toBe(401);
        expect(await repo.count(1)).toBe(0);
    });
    it("accepts a job, returns Location and never exposes private payloads", async () => {
        const response = await submit(valid);
        expect(response.status).toBe(202);
        const dto = await response.json();
        expect(dto).toMatchObject({ id: 1, type: valid.type, status: "QUEUED", attemptCount: 0, result: null });
        expect(response.headers.get("location")).toBe("/v1/jobs/1");
        expect(response.headers.get("cache-control")).toBe("no-store");
        for (const field of ["payload", "tenantId", "version", "errorMessage"]) expect(dto).not.toHaveProperty(field);
        expect(JSON.stringify(dto)).not.toContain("private-value");
        expect((await request("/v1/jobs/1")).status).toBe(200);
    });
    it("rejects tenant overrides, invalid priorities, invalid IDs and repeated query params", async () => {
        for (const body of [{ ...valid, tenantId: 2 }, { ...valid, priority: 11 }, { ...valid, payload: [] }]) {
            expect((await submit(body)).status).toBe(400);
        }
        for (const path of ["/v1/jobs/0", "/v1/jobs/2147483648", "/v1/jobs?limit=101", "/v1/jobs?limit=1&limit=2", "/v1/jobs?status=UNKNOWN"]) {
            expect((await request(path)).status).toBe(400);
        }
    });
    it("rejects malformed JSON, unsupported media types, oversized bodies and idempotency keys", async () => {
        const post = (body: string, headers: Record<string, string>) => request("/v1/jobs", { method: "POST", body, headers });
        expect((await post("{", { "Content-Type": "application/json" })).status).toBe(400);
        expect((await post("text", { "Content-Type": "text/plain" })).status).toBe(415);
        expect((await submit({ ...valid, payload: { large: "x".repeat(270_000) } })).status).toBe(413);
        expect((await post(JSON.stringify(valid), { "Content-Type": "application/json", "Idempotency-Key": "test" })).status).toBe(400);
    });
    it("isolates tenants and paginates using descending integer cursors", async () => {
        await submit(valid); await submit(valid, "test-b"); await submit(valid);
        expect((await request("/v1/jobs/2")).status).toBe(404);
        expect((await request("/v1/jobs/2/cancel", { method: "POST" })).status).toBe(404);
        const first = await (await request("/v1/jobs?limit=1&status=QUEUED")).json();
        expect(first.items.map((job: {id: number}) => job.id)).toEqual([3]); expect(first.nextCursor).toBe(3);
        const second = await (await request(`/v1/jobs?limit=1&cursor=${first.nextCursor}`)).json();
        expect(second.items.map((job: {id: number}) => job.id)).toEqual([1]); expect(second.nextCursor).toBeNull();
    });
    it("cancels once, returns repeatable responses and rejects running cancellation", async () => {
        await submit(valid);
        const first = await request("/v1/jobs/1/cancel", { method: "POST" });
        expect(first.status).toBe(200); expect((await first.json()).status).toBe("CANCELLED");
        expect((await request("/v1/jobs/1/cancel", { method: "POST" })).status).toBe(200);
        expect(repo.events.filter(e => e.event.eventType === "JOB_CANCELLED")).toHaveLength(1);
        const running = await repo.create(newJob()); running.start();
        await repo.update(running, 0, { eventType: "JOB_STARTED" });
        expect((await request(`/v1/jobs/${running.getId()}/cancel`, { method: "POST" })).status).toBe(409);
    });
    it("returns a sanitized failure response", async () => {
        const job = await repo.create(newJob()); job.start();
        const running = await repo.update(job, 0, { eventType: "JOB_STARTED" });
        running.fail("PRIVATE_CODE", "private database details");
        await repo.update(running, 1, { eventType: "JOB_FAILED" });
        const response = await request(`/v1/jobs/${job.getId()}`);
        const dto = await response.json();
        expect(dto.error).toEqual({ code: "HANDLER_FAILED", message: "The job failed." });
        expect(JSON.stringify(dto)).not.toContain("private database details");
    });
    it("returns 404 for unknown routes", async () => {
        expect((await request("/unknown")).status).toBe(404);
    });
});
