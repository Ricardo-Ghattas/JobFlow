import "dotenv/config";
import { prisma } from "../src/infrastructure/database/prisma.js";
import { createAuthModule } from "../src/modules/auth/auth.module.js";

// Run only as a trusted operator with access to DATABASE_URL.
// No API endpoint exposes these privileged operations.
async function main(): Promise<void> {
    const [command, tenant, value, expiry, ...extra] = process.argv.slice(2);
    const auth = createAuthModule(prisma);
    if (command === "issue" && tenant && value && extra.length === 0) {
        const result = await auth.issueApiKey.execute({ tenantId: Number(tenant), name: value,
            expiresAt: expiry === undefined ? null : new Date(expiry) });
        // One-time output. Do not run in CI or terminals that retain secrets.
        console.log(`API key ID: ${result.apiKeyId}\nAPI key (shown once): ${result.rawKey}`);
    } else if (command === "revoke" && tenant && value && expiry === undefined && extra.length === 0) {
        const changed = await auth.revokeApiKey.execute(Number(tenant), Number(value));
        console.log(changed ? "API key revoked." : "No active revocation target found.");
        if (!changed) process.exitCode = 1;
    } else {
        console.error("Usage: issue <tenantId> <name> [expiry ISO date] | revoke <tenantId> <apiKeyId>");
        process.exitCode = 1;
    }
}

main().catch(() => {
    // Do not print raw database errors or credentials to logs.
    console.error("API key operation failed. Verify inputs, tenant and database connection.");
    process.exitCode = 1;
}).finally(async () => { await prisma.$disconnect(); }).catch(() => {
    console.error("Database disconnect failed."); process.exitCode = 1;
});
