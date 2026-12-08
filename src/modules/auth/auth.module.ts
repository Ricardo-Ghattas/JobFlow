import type { PrismaClient } from "../../generated/prisma/client.js";
import { PrismaApiKeyRepository } from "./infrastructure/prisma-api-key.repository.js";
import { NodeApiKeyCrypto } from "./infrastructure/node-api-key.crypto.js";
import { AuthenticateApiKeyUseCase } from "./application/authenticate-api-key.use-case.js";
import { IssueApiKeyUseCase, RevokeApiKeyUseCase } from "./application/manage-api-keys.use-case.js";
import { createAuthenticationMiddleware } from "./presentation/auth.middleware.js";

// Composition root for authentication. No global Prisma singleton is imported.
export function createAuthModule(prisma: PrismaClient) {
    const repository = new PrismaApiKeyRepository(prisma);
    const crypto = new NodeApiKeyCrypto();
    const authenticateApiKey = new AuthenticateApiKeyUseCase(repository, crypto);
    return {
        authenticate: createAuthenticationMiddleware(authenticateApiKey),
        issueApiKey: new IssueApiKeyUseCase(repository, crypto),
        revokeApiKey: new RevokeApiKeyUseCase(repository),
    };
}
