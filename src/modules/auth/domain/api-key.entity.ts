import type { ApiKeyProps, AuthContext } from "./IAuth.js";

export class ApiKey {
    private constructor(private readonly props: ApiKeyProps) {}

    // Restore persisted metadata, without retaining the credential itself.
    public static rehydrate(props: ApiKeyProps): ApiKey {
        return new ApiKey({
            ...props,
            createdAt: new Date(props.createdAt.getTime()),
            expiresAt: props.expiresAt === null ? null : new Date(props.expiresAt.getTime()),
            revokedAt: props.revokedAt === null ? null : new Date(props.revokedAt.getTime()),
        });
    }

    public getId(): number { return this.props.id; }
    public getTenantId(): number { return this.props.tenantId; }
    public getName(): string { return this.props.name; }
    public getCreatedAt(): Date { return new Date(this.props.createdAt.getTime()); }
    public getExpiresAt(): Date | null {
        return this.props.expiresAt === null ? null : new Date(this.props.expiresAt.getTime());
    }
    public getRevokedAt(): Date | null {
        return this.props.revokedAt === null ? null : new Date(this.props.revokedAt.getTime());
    }

    // Expiry is exclusive: a key expires at the exact expiration time.
    // Any revocation immediately disables the key.
    public isActive(now: Date): boolean {
        const time = now.getTime();
        const { id, tenantId, revokedAt, expiresAt } = this.props;
        return Number.isInteger(id) && id > 0 && id <= 2_147_483_647 &&
            Number.isInteger(tenantId) && tenantId > 0 && tenantId <= 2_147_483_647 &&
            Number.isFinite(time) && revokedAt === null &&
            (expiresAt === null || time < expiresAt.getTime());
    }

    public toAuthContext(): AuthContext {
        return { tenantId: this.props.tenantId, apiKeyId: this.props.id };
    }
}
