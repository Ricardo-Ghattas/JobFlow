import { describe, expect, it, vi } from "vitest";
import { ApiKey } from "../../src/modules/auth/domain/api-key.entity.js";
import type { ApiKeyRepository } from "../../src/modules/auth/domain/api-key.repository.js";
import { NodeApiKeyCrypto } from "../../src/modules/auth/infrastructure/node-api-key.crypto.js";
import { AuthenticateApiKeyUseCase } from "../../src/modules/auth/application/authenticate-api-key.use-case.js";
import { IssueApiKeyUseCase, RevokeApiKeyUseCase } from "../../src/modules/auth/application/manage-api-keys.use-case.js";
import { InvalidCredentialsError, AuthenticationUnavailableError, InvalidApiKeyInputError, TenantNotFoundError } from "../../src/modules/auth/application/auth.errors.js";
import type { ApiKeyProps } from "../../src/modules/auth/domain/IAuth.js";

const now = new Date("2026-12-08T12:00:00Z");
const crypto = new NodeApiKeyCrypto();
function key(overrides: Partial<ApiKeyProps> = {}): ApiKey {
    return ApiKey.rehydrate({ id: 7, tenantId: 12, name: "Test", createdAt: new Date(0), expiresAt: null, revokedAt: null, ...overrides });
}
function repository(found: ApiKey | null = key()) {
    return {
        findByHash: vi.fn<ApiKeyRepository["findByHash"]>().mockResolvedValue(found),
        tenantExists: vi.fn<ApiKeyRepository["tenantExists"]>().mockResolvedValue(true),
        create: vi.fn<ApiKeyRepository["create"]>().mockResolvedValue(key()),
        revoke: vi.fn<ApiKeyRepository["revoke"]>().mockResolvedValue(true),
    } satisfies ApiKeyRepository;
}

describe("API key authentication", () => {
    it("hashes credentials using the seed-compatible SHA-256 format", () => {
        expect(crypto.hash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        const generated = crypto.generate();
        expect(generated).toMatch(/^jf_[A-Za-z0-9_-]{43}$/);
        expect(crypto.generate()).not.toBe(generated);
    });
    it("returns only the trusted tenant and key IDs", async () => {
        const repo = repository();
        const useCase = new AuthenticateApiKeyUseCase(repo, crypto, () => now);
        expect(await useCase.execute("test-key")).toEqual({ tenantId: 12, apiKeyId: 7 });
        expect(repo.findByHash).toHaveBeenCalledWith(crypto.hash("test-key"));
    });
    it.each([null, "", "bad key", "x,y", "x\n", "x".repeat(513)])("rejects malformed key %s before DB access", async (input) => {
        const repo = repository();
        await expect(new AuthenticateApiKeyUseCase(repo, crypto).execute(input)).rejects.toBeInstanceOf(InvalidCredentialsError);
        expect(repo.findByHash).not.toHaveBeenCalled();
    });
    it.each([null, key({ revokedAt: now }), key({ expiresAt: now }), key({ expiresAt: new Date(now.getTime() - 1) })])("rejects missing, revoked or expired keys", async (found) => {
        await expect(new AuthenticateApiKeyUseCase(repository(found), crypto, () => now).execute("test-key")).rejects.toBeInstanceOf(InvalidCredentialsError);
    });
    it("accepts a key before expiry", async () => {
        const repo = repository(key({ expiresAt: new Date(now.getTime() + 1) }));
        await expect(new AuthenticateApiKeyUseCase(repo, crypto, () => now).execute("test-key")).resolves.toEqual({ tenantId: 12, apiKeyId: 7 });
    });
    it("fails closed when the repository is unavailable", async () => {
        const repo = repository(); repo.findByHash.mockRejectedValueOnce(new Error("database details"));
        await expect(new AuthenticateApiKeyUseCase(repo, crypto).execute("test-key")).rejects.toBeInstanceOf(AuthenticationUnavailableError);
    });
    it("protects mutable dates", () => {
        const expiry = new Date(now.getTime() + 1000);
        const entity = key({ expiresAt: expiry });
        expiry.setTime(0); entity.getExpiresAt()?.setTime(0);
        expect(entity.isActive(now)).toBe(true);
    });
});

describe("Operator key management", () => {
    it("issues a secret once and persists only its hash", async () => {
        const repo = repository();
        const result = await new IssueApiKeyUseCase(repo, crypto, () => now).execute({ tenantId: 12, name: " Test " });
        expect(result.apiKeyId).toBe(7);
        expect(repo.create).toHaveBeenCalledWith({ tenantId: 12, name: "Test", keyHash: crypto.hash(result.rawKey), expiresAt: null });
        expect(JSON.stringify(repo.create.mock.calls)).not.toContain(result.rawKey);
    });
    it("rejects nonexistent tenants", async () => {
        const repo = repository(); repo.tenantExists.mockResolvedValue(false);
        await expect(new IssueApiKeyUseCase(repo, crypto).execute({ tenantId: 12, name: "Test" })).rejects.toBeInstanceOf(TenantNotFoundError);
        expect(repo.create).not.toHaveBeenCalled();
    });
    it("rejects expired issuance and invalid IDs", async () => {
        const repo = repository(); const useCase = new IssueApiKeyUseCase(repo, crypto, () => now);
        await expect(useCase.execute({ tenantId: 12, name: "Test", expiresAt: now })).rejects.toBeInstanceOf(InvalidApiKeyInputError);
        await expect(useCase.execute({ tenantId: 0, name: "Test" })).rejects.toBeInstanceOf(InvalidApiKeyInputError);
        expect(repo.create).not.toHaveBeenCalled();
    });
    it("revokes using both tenant and key IDs", async () => {
        const repo = repository();
        const useCase = new RevokeApiKeyUseCase(repo, () => now);
        expect(await useCase.execute(12, 7)).toBe(true);
        expect(repo.revoke).toHaveBeenCalledWith(12, 7, now);
        repo.revoke.mockResolvedValue(false);
        expect(await useCase.execute(99, 7)).toBe(false);
    });
});
