import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiKey } from "../../src/modules/auth/domain/api-key.entity.js";
import type { ApiKeyRepository } from "../../src/modules/auth/domain/api-key.repository.js";
import { AuthenticateApiKeyUseCase } from "../../src/modules/auth/application/authenticate-api-key.use-case.js";
import { NodeApiKeyCrypto } from "../../src/modules/auth/infrastructure/node-api-key.crypto.js";
import { createAuthenticationMiddleware } from "../../src/modules/auth/presentation/auth.middleware.js";

const crypto = new NodeApiKeyCrypto();
const active = ApiKey.rehydrate({ id: 4, tenantId: 9, name: "Test", createdAt: new Date(0), revokedAt: null, expiresAt: null });
const revoked = ApiKey.rehydrate({ id: 5, tenantId: 9, name: "Revoked", createdAt: new Date(0), revokedAt: new Date(), expiresAt: null });
const repo: ApiKeyRepository = {
    findByHash: vi.fn(async (hash: string) => {
        if (hash === crypto.hash("outage")) throw new Error("Sensitive DB error");
        if (hash === crypto.hash("valid-key")) return active;
        if (hash === crypto.hash("revoked-key")) return revoked;
        return null;
    }),
    tenantExists: vi.fn(async () => true), create: vi.fn(async () => active), revoke: vi.fn(async () => true),
};
let server: Server;
let baseUrl: string;
beforeAll(async () => {
    const app = express();
    app.get("/protected", createAuthenticationMiddleware(new AuthenticateApiKeyUseCase(repo, crypto)), (_req, res) => {
        res.json(res.locals.auth);
    });
    server = await new Promise<Server>((resolve, reject) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
        instance.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });

describe("Authentication HTTP contract", () => {
    it("sets the trusted context and ignores spoofed tenant headers", async () => {
        const response = await fetch(`${baseUrl}/protected`, { headers: { Authorization: "Bearer valid-key", "X-Tenant-Id": "99" } });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ tenantId: 9, apiKeyId: 4 });
        expect(response.headers.get("cache-control")).toBe("no-store");
    });
    it.each([undefined, "Basic valid-key", "Bearer missing", "Bearer revoked-key", "Bearer valid-key, Bearer other"])("returns generic 401 for %s", async (authorization) => {
        const response = await fetch(`${baseUrl}/protected`, { headers: authorization === undefined ? {} : { Authorization: authorization } });
        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toBe("Bearer");
        expect(await response.json()).toEqual({ error: { code: "UNAUTHORIZED", message: "Valid authentication is required." } });
    });
    it("returns sanitized 503 when database access fails", async () => {
        const response = await fetch(`${baseUrl}/protected`, { headers: { Authorization: "Bearer outage" } });
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: { code: "AUTH_UNAVAILABLE", message: "Authentication is temporarily unavailable." } });
    });
});
