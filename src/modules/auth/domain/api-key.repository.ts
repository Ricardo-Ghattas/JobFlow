import type { ApiKey } from "./api-key.entity.js";
import type { CreateApiKeyRecord } from "./IAuth.js";

export interface ApiKeyRepository {
    // Find by a unique SHA-256 digest; never by plaintext credentials.
    findByHash(keyHash: string): Promise<ApiKey | null>;
    tenantExists(tenantId: number): Promise<boolean>;
    // Persist metadata and digest only. The database assigns the ID.
    create(record: CreateApiKeyRecord): Promise<ApiKey>;
    // Atomic, tenant-scoped revocation. Already revoked or missing keys
    // return false; the original revocation timestamp is never overwritten.
    revoke(tenantId: number, apiKeyId: number, now: Date): Promise<boolean>;
}
