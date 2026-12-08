import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { PrismaApiKeyRepository } from "../../src/modules/auth/infrastructure/prisma-api-key.repository.js";
import { NodeApiKeyCrypto } from "../../src/modules/auth/infrastructure/node-api-key.crypto.js";
import { AuthenticateApiKeyUseCase } from "../../src/modules/auth/application/authenticate-api-key.use-case.js";
import { IssueApiKeyUseCase, RevokeApiKeyUseCase } from "../../src/modules/auth/application/manage-api-keys.use-case.js";
import { InvalidCredentialsError } from "../../src/modules/auth/application/auth.errors.js";

// Same opt-in convention as the Jobs integration suite; never use DATABASE_URL.
const databaseUrl = process.env.TEST_DATABASE_URL;
const enabled = process.env.JOBFLOW_RUN_DB_TESTS === "1" && !!databaseUrl;
let prisma: PrismaClient | undefined;
let repo: PrismaApiKeyRepository;
const crypto = new NodeApiKeyCrypto();
const tenantIds: number[] = [];
async function createTenant(): Promise<number> {
    const tenant = await prisma!.tenants.create({ data: { name: "Auth test", slug: `auth-test-${randomUUID()}` } });
    tenantIds.push(tenant.id);
    return tenant.id;
}

describe.skipIf(!enabled)("Prisma API key repository (disposable database)", () => {
    beforeAll(async () => {
        prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl! }) });
        await prisma.$connect();
        repo = new PrismaApiKeyRepository(prisma);
    });
    afterAll(async () => {
        if (!prisma) return;
        try {
            if (tenantIds.length) {
                await prisma.$transaction(async tx => {
                    await tx.api_keys.deleteMany({ where: { tenant_id: { in: tenantIds } } });
                    await tx.tenants.deleteMany({ where: { id: { in: tenantIds } } });
                });
            }
        } finally { await prisma.$disconnect(); }
    });
    it("persists only a digest, authenticates and revokes atomically within a tenant", async () => {
        const tenantId = await createTenant();
        const otherId = await createTenant();
        const issued = await new IssueApiKeyUseCase(repo, crypto).execute({ tenantId, name: "Test" });
        const row = await prisma!.api_keys.findUniqueOrThrow({ where: { id: issued.apiKeyId } });
        expect(row.key_hash).toBe(crypto.hash(issued.rawKey));
        expect(row.key_hash).not.toBe(issued.rawKey);
        const authenticate = new AuthenticateApiKeyUseCase(repo, crypto);
        expect(await authenticate.execute(issued.rawKey)).toEqual({ tenantId, apiKeyId: issued.apiKeyId });
        const revoke = new RevokeApiKeyUseCase(repo);
        expect(await revoke.execute(otherId, issued.apiKeyId)).toBe(false);
        await expect(authenticate.execute(issued.rawKey)).resolves.toEqual({ tenantId, apiKeyId: issued.apiKeyId });
        const results = await Promise.all([revoke.execute(tenantId, issued.apiKeyId), revoke.execute(tenantId, issued.apiKeyId)]);
        expect(results.filter(Boolean)).toHaveLength(1);
        await expect(authenticate.execute(issued.rawKey)).rejects.toBeInstanceOf(InvalidCredentialsError);
    });
    it("rejects expired persisted keys", async () => {
        const tenantId = await createTenant();
        const rawKey = crypto.generate();
        await repo.create({ tenantId, name: "Expired", keyHash: crypto.hash(rawKey), expiresAt: new Date(0) });
        await expect(new AuthenticateApiKeyUseCase(repo, crypto).execute(rawKey)).rejects.toBeInstanceOf(InvalidCredentialsError);
    });
});
