import type { Request, Response, RequestHandler } from "express";
import type { CreateJobUseCase } from "../application/create-job.use-case.js";
import type { GetJobUseCase } from "../application/get-job.use-case.js";
import type { ListJobsUseCase } from "../application/list-jobs.use-case.js";
import type { CancelJobUseCase } from "../application/cancel-job.use-case.js";
import { parseCreateJobBody, parseJobId, parseListJobsQuery } from "./job.validator.js";
import { toJobDto, toJobListDto } from "./job.dto.js";
import { JobHttpError } from "./job.http-errors.js";

// The authentication middleware must set this server-owned context only
// after validating the credential and checking tenant access.
export interface AuthContext { tenantId: number }

function authenticatedTenantId(res: Response): number {
    const auth: unknown = res.locals.auth;
    if (typeof auth !== "object" || auth === null || !("tenantId" in auth) ||
        typeof auth.tenantId !== "number" || !Number.isInteger(auth.tenantId) ||
        auth.tenantId < 1 || auth.tenantId > 2_147_483_647) {
        throw new JobHttpError(401, "UNAUTHORIZED", "Valid authentication is required.");
    }
    return auth.tenantId;
}

// Explicitly forward rejected promises, compatible with Express 4 and 5.
function asyncHandler(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
    return (req, res, next) => { void handler(req, res).catch(next); };
}

export class JobController {
    constructor(
        private readonly createJobUseCase: CreateJobUseCase,
        private readonly getJobUseCase: GetJobUseCase,
        private readonly listJobsUseCase: ListJobsUseCase,
        private readonly cancelJobUseCase: CancelJobUseCase
    ) {}

    // POST /v1/jobs — return only after durable acceptance.
    public readonly create: RequestHandler = asyncHandler(async (req, res) => {
        const tenantId = authenticatedTenantId(res);
        if (!req.is("application/json")) {
            throw new JobHttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/json.");
        }
        // Reject rather than silently ignore an unsupported deduplication key.
        if (req.get("Idempotency-Key") !== undefined) {
            throw new JobHttpError(400, "IDEMPOTENCY_NOT_SUPPORTED", "Idempotency keys are not supported in Milestone 1.");
        }
        const input = parseCreateJobBody(req.body);
        const job = await this.createJobUseCase.execute(tenantId, input);
        const dto = toJobDto(job);
        // Router is mounted at /v1/jobs; baseUrl preserves the mount prefix.
        res.location(`${req.baseUrl}/${dto.id}`).status(202).json(dto);
    });

    // GET /v1/jobs/:id — a tenant-scoped lookup.
    public readonly get: RequestHandler = asyncHandler(async (req, res) => {
        const tenantId = authenticatedTenantId(res);
        const jobId = parseJobId(req.params.id);
        const job = await this.getJobUseCase.execute(tenantId, jobId);
        res.status(200).json(toJobDto(job));
    });

    // GET /v1/jobs — validate filters and numeric continuation cursor.
    public readonly list: RequestHandler = asyncHandler(async (req, res) => {
        const tenantId = authenticatedTenantId(res);
        const input = parseListJobsQuery(req.query);
        const result = await this.listJobsUseCase.execute(tenantId, input);
        res.status(200).json(toJobListDto(result));
    });

    // POST /v1/jobs/:id/cancel — Milestone 1 supports immediate cancellation.
    public readonly cancel: RequestHandler = asyncHandler(async (req, res) => {
        const tenantId = authenticatedTenantId(res);
        const jobId = parseJobId(req.params.id);
        const job = await this.cancelJobUseCase.execute(tenantId, jobId);
        res.status(200).json(toJobDto(job));
    });
}
