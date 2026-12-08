import type { AuthContext } from "../domain/IAuth.js";
import type { ApiKeyRepository } from "../domain/api-key.repository.js";
import type { ApiKeyCrypto } from "./api-key-crypto.port.js";
import { InvalidCredentialsError, AuthenticationUnavailableError } from "./auth.errors.js";

// RFC 6750 bearer-token character set. Accept existing seed keys as well
// as generated keys; production keys must be cryptographically random.
export function isValidBearerToken(rawKey: unknown): rawKey is string {
    return typeof rawKey === "string" && rawKey.length >= 1 && rawKey.length <= 512 &&
        /^[A-Za-z0-9._~+/-]+=*(?![\s\S])/.test(rawKey);
}

export class AuthenticateApiKeyUseCase {
    constructor(
        private readonly repository: ApiKeyRepository,
        private readonly crypto: ApiKeyCrypto,
        private readonly clock: () => Date = () => new Date(),
    ) {}

    public async execute(rawKey: unknown): Promise<AuthContext> {
        // Reject malformed credentials before making a database query.
        if (!isValidBearerToken(rawKey)) throw new InvalidCredentialsError();

        const digest = this.crypto.hash(rawKey);
        const key = await this.repository.findByHash(digest).catch(() => {
            // Never expose database errors or their connection details.
            throw new AuthenticationUnavailableError();
        });

        // Evaluate expiry after the database lookup, not before it.
        // All invalid, expired and revoked credentials have the same response.
        if (key === null || !key.isActive(this.clock())) {
            throw new InvalidCredentialsError();
        }
        return key.toAuthContext();
    }
}
