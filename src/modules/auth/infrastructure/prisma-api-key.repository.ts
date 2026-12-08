import type { PrismaClient } from "../../../generated/prisma/client.js";
import { ApiKey } from "../domain/api-key.entity.js";
import type { ApiKeyRepository } from "../domain/api-key.repository.js";
import type { CreateApiKeyRecord } from "../domain/IAuth.js";

// Explicit select prevents the credential digest from leaking into entities.
const keyMetadata = {
    id: true, tenant_id: true, name: true, created_at: true,
    expires_at: true, revoked_at: true,
} as const;

type KeyRow = {
    id: number; tenant_id: number; name: string; created_at: Date;
    expires_at: Date | null; revoked_at: Date | null;
};

function toDomain(row: KeyRow): ApiKey {
    return ApiKey.rehydrate({
        id: row.id, tenantId: row.tenant_id, name: row.name,
        createdAt: row.created_at, expiresAt: row.expires_at, revokedAt: row.revoked_at,
    });
}

export class PrismaApiKeyRepository implements ApiKeyRepository {
    constructor(private readonly prisma: PrismaClient) {}

    public async findByHash(keyHash: string): Promise<ApiKey | null> {
        // key_hash is unique in the existing schema. Tenant FK is mandatory.
        const row = await this.prisma.api_keys.findUnique({
            where: { key_hash: keyHash }, select: keyMetadata,
        });
        return row === null ? null : toDomain(row);
    }

    public async tenantExists(tenantId: number): Promise<boolean> {
        return (await this.prisma.tenants.findUnique({
            where: { id: tenantId }, select: { id: true },
        })) !== null;
    }

    public async create(record: CreateApiKeyRecord): Promise<ApiKey> {
        const row = await this.prisma.api_keys.create({
            data: { tenant_id: record.tenantId, name: record.name,
                key_hash: record.keyHash, expires_at: record.expiresAt },
            select: keyMetadata,
        });
        return toDomain(row);
    }

    public async revoke(tenantId: number, apiKeyId: number, now: Date): Promise<boolean> {
        // Atomic and idempotent; no read-then-write race or cross-tenant update.
        const result = await this.prisma.api_keys.updateMany({
            where: { id: apiKeyId, tenant_id: tenantId, revoked_at: null },
            data: { revoked_at: now },
        });
        return result.count === 1;
    }
}
