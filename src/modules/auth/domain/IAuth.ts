// Database-independent authentication types. No plaintext key or hash is
// returned to callers when authenticating a request.
export interface ApiKeyProps {
    id: number;
    tenantId: number;
    name: string;
    createdAt: Date;
    expiresAt: Date | null;
    revokedAt: Date | null;
}

export interface AuthContext {
    tenantId: number;
    apiKeyId: number;
}

export interface CreateApiKeyRecord {
    tenantId: number;
    name: string;
    keyHash: string;
    expiresAt: Date | null;
}
