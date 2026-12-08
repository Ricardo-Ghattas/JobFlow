import { Router, json, type RequestHandler } from "express";
import type { JobController } from "./job.controller.js";

// Inject authentication rather than making the Jobs module depend on
// a specific implementation of API key authentication.
export function createJobRouter(controller: JobController, authenticate: RequestHandler): Router {
    const router = Router();

    // Every Jobs endpoint requires authentication. Never use a no-op here.
    router.use(authenticate);
    router.use((_req, res, next) => {
        res.setHeader("Cache-Control", "no-store");
        next();
    });

    // Parse JSON only for submission, after authentication. The limit is a
    // deliberate Milestone 1 policy; large workloads should use file references.
    router.post("/", json({ limit: "256kb", strict: true }), controller.create);
    router.get("/", controller.list);
    router.get("/:id", controller.get);
    router.post("/:id/cancel", controller.cancel);

    return router;
}
