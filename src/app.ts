import express, { type RequestHandler } from "express";

import type { JobRepository } from "./modules/jobs/domain/job.repository.js";

import { CreateJobUseCase } from "./modules/jobs/application/create-job.use-case.js";
import { GetJobUseCase } from "./modules/jobs/application/get-job.use-case.js";
import { ListJobsUseCase } from "./modules/jobs/application/list-jobs.use-case.js";
import { CancelJobUseCase } from "./modules/jobs/application/cancel-job.use-case.js";

import { JobController } from "./modules/jobs/presentation/job.controller.js";
import { createJobRouter } from "./modules/jobs/presentation/job.routes.js";

import {
    jobErrorHandler,
    notFoundHandler,
} from "./modules/jobs/presentation/job.http-errors.js";

export function createApp(
    jobRepository: JobRepository,
    authenticate: RequestHandler,
    checkReadiness: () => Promise<boolean> = async () => false
) {

    // ======================================
    // EXPRESS INITIALIZATION
    // ======================================

    const app = express();

    // Disable unnecessary framework information.
    app.disable("x-powered-by");

    // Use predictable query parameter parsing.
    app.set("query parser", "simple");

    // ======================================
    // APPLICATION USE CASES
    // ======================================

    const createJobUseCase =
        new CreateJobUseCase(jobRepository);

    const getJobUseCase =
        new GetJobUseCase(jobRepository);

    const listJobsUseCase =
        new ListJobsUseCase(jobRepository);

    const cancelJobUseCase =
        new CancelJobUseCase(jobRepository);

    // ======================================
    // CONTROLLERS
    // ======================================

    const jobController = new JobController(
        createJobUseCase,
        getJobUseCase,
        listJobsUseCase,
        cancelJobUseCase
    );

    // ======================================
    // HEALTH ENDPOINTS
    // ======================================

    // Check whether the HTTP server is alive.
    app.get("/health", (_req, res) => {
        res.status(200).json({
            status: "ok",
        });
    });

    // Check whether the application is ready
    // to accept requests.
    app.get("/health/ready", async (_req, res) => {
        try {
            const ready = await checkReadiness();

            res.status(ready ? 200 : 503).json({
                status: ready ? "ready" : "unavailable",
            });

        } catch {
            res.status(503).json({
                status: "unavailable",
            });
        }
    });

    // ======================================
    // ROUTES
    // ======================================

    app.use(
        "/v1/jobs",
        createJobRouter(
            jobController,
            authenticate
        )
    );

    // Register additional modules and Swagger here.

    // ======================================
    // GLOBAL ERROR HANDLING
    // ======================================

    app.use(notFoundHandler);
    app.use(jobErrorHandler);

    // Return the application without starting
    // the HTTP server. This enables isolated testing.
    return app;
}