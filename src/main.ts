import "dotenv/config";

import { createApp } from "./app.js";
import { prisma } from "./infrastructure/database/prisma.js";

import { PrismaJobRepository } from "./modules/jobs/infrastructure/prisma-job.repository.js";

import { createAuthModule } from "./modules/auth/auth.module.js";
// ======================================
// SERVER CONFIGURATION
// ======================================

const PORT = Number(process.env.PORT ?? 3100);
const HOST = process.env.HOST ?? "127.0.0.1";

// Validate the configured port.
if (
    !Number.isInteger(PORT) ||
    PORT < 1 ||
    PORT > 65535
) {
    throw new Error("Invalid server port.");
}

// ======================================
// DEPENDENCY INJECTION
// ======================================

// Initialize the authentication module.
const { authenticate } = createAuthModule(prisma);

// Initialize the Jobs repository.
const jobRepository = new PrismaJobRepository(prisma);

// Initialize Express with authentication.
const app = createApp(
    jobRepository,
    authenticate,
    async () => {
        await prisma.$queryRaw`SELECT 1`;
        return true;
    }
);
// ======================================
// START SERVER
// ======================================

async function bootstrap(): Promise<void> {

    // Verify the database connection before starting.
    await prisma.$connect();

    const server = app.listen(PORT, HOST, () => {
        console.log(
            `JobFlow running at http://${HOST}:${PORT}`
        );
    });

    let shuttingDown = false;

    // ======================================
    // GRACEFUL SHUTDOWN
    // ======================================

    async function shutdown(
        signal: string
    ): Promise<void> {

        if (shuttingDown) {
            return;
        }

        shuttingDown = true;

        console.log(`Received ${signal}. Shutting down...`);

        // Force termination if shutdown stalls.
        const timeout = setTimeout(() => {
            console.error("Graceful shutdown timed out.");
            process.exit(1);
        }, 10_000);

        timeout.unref();

        try {

            // Stop accepting new HTTP connections.
            await new Promise<void>((resolve, reject) => {
                server.close((error) => {
                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }
                });
            });

            // Disconnect from PostgreSQL.
            await prisma.$disconnect();

            console.log("JobFlow stopped successfully.");

            process.exitCode = 0;

        } catch (error) {

            console.error("Shutdown failed.", error);
            process.exitCode = 1;

        } finally {
            clearTimeout(timeout);
        }
    }

    // Listen for operating system termination signals.
    process.on("SIGINT", () => {
        void shutdown("SIGINT");
    });

    process.on("SIGTERM", () => {
        void shutdown("SIGTERM");
    });

    // Handle server startup failures.
    server.on("error", (error) => {
        console.error("HTTP server failed.", error);

        void prisma.$disconnect().finally(() => {
            process.exit(1);
        });
    });
}

// ======================================
// APPLICATION ENTRY POINT
// ======================================

bootstrap().catch(async (error) => {

    console.error("Failed to start JobFlow.", error);

    try {
        await prisma.$disconnect();
    } finally {
        process.exit(1);
    }
});
