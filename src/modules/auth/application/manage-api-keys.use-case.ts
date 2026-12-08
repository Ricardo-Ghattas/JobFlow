import type { ApiKeyRepository } from "../domain/api-key.repository.js";
import type { ApiKeyCrypto } from "./api-key-crypto.port.js";
import { InvalidApiKeyInputError, TenantNotFoundError } from "./auth.errors.js";

function validateId(value: number, name: string): void {
    if (!Number.isInteger(value) || value < 1 || value > 2_147_483_647) {
        throw new InvalidApiKeyInputError(`${name} must be a positive integer.`);
    }
}

export interface IssueApiKeyInput {
    tenantId: number;
    name: string;
    expiresAt?: Date | null;
}

// This use case is for trusted operators only, not a public HTTP endpoint.
export class IssueApiKeyUseCase {
    constructor(private readonly repository: ApiKeyRepository,
        private readonly crypto: ApiKeyCrypto,
        private readonly clock: () => Date = () => new Date()) {}

    public async execute(input: IssueApiKeyInput): Promise<{ apiKeyId: number; rawKey: string }> {
        validateId(input.tenantId, "Tenant ID");
        if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 100) {
            throw new InvalidApiKeyInputError("Key name must contain 1–100 characters.");
        }
        const expiresAt = input.expiresAt ?? null;
        if (expiresAt !== null && (!(expiresAt instanceof Date) ||
            !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= this.clock().getTime())) {
            throw new InvalidApiKeyInputError("Expiry must be a valid future date.");
        }
        if (!await this.repository.tenantExists(input.tenantId)) throw new TenantNotFoundError();

        // Generate a high-entropy token; only the hash goes to PostgreSQL.
        const rawKey = this.crypto.generate();
        const key = await this.repository.create({
            tenantId: input.tenantId,
            name: input.name.trim(),
            keyHash: this.crypto.hash(rawKey),
            expiresAt: expiresAt === null ? null : new Date(expiresAt.getTime()),
        });
        // The operator sees the raw secret once; it cannot be recovered later.
        return { apiKeyId: key.getId(), rawKey };
    }
}

export class RevokeApiKeyUseCase {
    constructor(private readonly repository: ApiKeyRepository,
        private readonly clock: () => Date = () => new Date()) {}

    public async execute(tenantId: number, apiKeyId: number): Promise<boolean> {
        validateId(tenantId, "Tenant ID");
        validateId(apiKeyId, "API key ID");
        return this.repository.revoke(tenantId, apiKeyId, this.clock());
    }
}
