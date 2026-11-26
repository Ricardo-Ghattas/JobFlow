import { createHash } from "node:crypto";
import { prisma } from "../src/infrastructure/database/prisma.js";

async function main() {
    // Prevent accidental production seeding.
    if (process.env.NODE_ENV !== "development") {
        throw new Error("Seeding is only allowed in development");
    }

    const apiKey = process.env.SEED_API_KEY;

    if (!apiKey) {
        throw new Error("SEED_API_KEY is not configured");
    }

    const keyHash = createHash("sha256")
        .update(apiKey)
        .digest("hex");

    console.log("Starting database seeding...");

    await prisma.$transaction(async (tx) => {

        // ==========================
        // 1. TENANT
        // ==========================

        const tenant = await tx.tenants.upsert({
            where: {
                slug: "structras-dev",
            },
            update: {},
            create: {
                name: "Structras Development",
                slug: "structras-dev",
            },
        });

        console.log("Tenant initialized");

        // ==========================
        // 2. API KEY
        // ==========================

        await tx.api_keys.upsert({
            where: {
                key_hash: keyHash,
            },
            update: {},
            create: {
                tenant_id: tenant.id,
                name: "Development API Key",
                key_hash: keyHash,
            },
        });

        console.log("API key initialized");

        // ==========================
        // 3. QUEUED JOB
        // ==========================

        const queuedPayload = {
            documentId: "doc-001",
            filename: "invoice.pdf",
        };

        const queuedJob = await tx.jobs.upsert({
            where: {
                public_id: "00000000-0000-4000-8000-000000000001",
            },
            update: {},
            create: {
                public_id: "00000000-0000-4000-8000-000000000001",
                tenant_id: tenant.id,
                type: "process_document",
                payload: queuedPayload,
                status: "QUEUED",
                priority: 5,

                events: {
                    create: {
                        event_type: "JOB_CREATED",
                        details: {
                            source: "seed",
                        },
                    },
                },

                outbox_events: {
                    create: {
                        event_type: "JOB_CREATED",
                        payload: {
                            type: "process_document",
                            publicId:
                                "00000000-0000-4000-8000-000000000001",
                        },
                    },
                },
            },
        });

        // ==========================
        // 4. SUCCESSFUL JOB
        // ==========================

        const startedAt = new Date(Date.now() - 5000);
        const completedAt = new Date();

        await tx.jobs.upsert({
            where: {
                public_id: "00000000-0000-4000-8000-000000000002",
            },
            update: {},
            create: {
                public_id: "00000000-0000-4000-8000-000000000002",
                tenant_id: tenant.id,
                type: "generate_report",
                payload: {
                    reportId: "report-001",
                    format: "pdf",
                },
                status: "SUCCEEDED",
                priority: 3,
                attempt_count: 1,
                created_at: startedAt,
                started_at: startedAt,
                completed_at: completedAt,

                result: {
                    filename: "report-001.pdf",
                    size: 2048,
                },

                attempts: {
                    create: {
                        attempt_no: 1,
                        worker_id: "worker-01",
                        status: "SUCCEEDED",
                        started_at: startedAt,
                        ended_at: completedAt,
                    },
                },

                events: {
                    create: [
                        {
                            event_type: "JOB_CREATED",
                            occurred_at: startedAt,
                        },
                        {
                            event_type: "JOB_STARTED",
                            occurred_at: startedAt,
                        },
                        {
                            event_type: "JOB_SUCCEEDED",
                            occurred_at: completedAt,
                        },
                    ],
                },

                outbox_events: {
                    create: {
                        event_type: "JOB_CREATED",
                        payload: {
                            type: "generate_report",
                            publicId:
                                "00000000-0000-4000-8000-000000000002",
                        },
                        created_at: startedAt,
                        dispatched_at: startedAt,
                    },
                },
            },
        });

        // ==========================
        // 5. FAILED JOB
        // ==========================

        await tx.jobs.upsert({
            where: {
                public_id: "00000000-0000-4000-8000-000000000003",
            },
            update: {},
            create: {
                public_id: "00000000-0000-4000-8000-000000000003",
                tenant_id: tenant.id,
                type: "send_notification",
                payload: {
                    email: "test@example.com",
                    message: "Test notification",
                },
                status: "FAILED",
                priority: 5,
                attempt_count: 1,
                created_at: startedAt,
                started_at: startedAt,
                completed_at: completedAt,

                error_code: "INVALID_RECIPIENT",
                error_message: "Recipient validation failed",

                attempts: {
                    create: {
                        attempt_no: 1,
                        worker_id: "worker-02",
                        status: "FAILED",
                        started_at: startedAt,
                        ended_at: completedAt,
                        error_code: "INVALID_RECIPIENT",
                        error_message: "Recipient validation failed",
                    },
                },

                events: {
                    create: [
                        {
                            event_type: "JOB_CREATED",
                            occurred_at: startedAt,
                        },
                        {
                            event_type: "JOB_STARTED",
                            occurred_at: startedAt,
                        },
                        {
                            event_type: "JOB_FAILED",
                            occurred_at: completedAt,
                        },
                    ],
                },

                outbox_events: {
                    create: {
                        event_type: "JOB_CREATED",
                        payload: {
                            type: "send_notification",
                            publicId:
                                "00000000-0000-4000-8000-000000000003",
                        },
                        created_at: startedAt,
                        dispatched_at: startedAt,
                    },
                },
            },
        });

        // ==========================
        // 6. IDEMPOTENCY KEY
        // ==========================

        const requestHash = createHash("sha256")
            .update(JSON.stringify({
                type: "process_document",
                priority: 5,
                payload: queuedPayload,
            }))
            .digest("hex");

        await tx.idempotency_keys.upsert({
            where: {
                tenant_id_key: {
                    tenant_id: tenant.id,
                    key: "seed-document-001",
                },
            },
            update: {},
            create: {
                tenant_id: tenant.id,
                job_id: queuedJob.id,
                key: "seed-document-001",
                request_hash: requestHash,
                expires_at: new Date(
                    Date.now() + 24 * 60 * 60 * 1000
                ),
            },
        });

        console.log("Sample jobs initialized");
        console.log("Job attempts initialized");
        console.log("Job events initialized");
        console.log("Outbox events initialized");
        console.log("Idempotency key initialized");
    });

    console.log("Database seeded successfully!");
}

main()
    .catch((error) => {
        console.error("Seeding failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });