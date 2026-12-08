import type { Request, RequestHandler } from "express";
import type { AuthenticateApiKeyUseCase } from "../application/authenticate-api-key.use-case.js";
import { AuthenticationUnavailableError, InvalidCredentialsError } from "../application/auth.errors.js";

export function readBearerToken(req: Request): string | null {
    // Reject duplicate Authorization headers rather than accepting the first
    // value chosen by Node or an upstream proxy.
    let count = 0;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (req.rawHeaders[i]?.toLowerCase() === "authorization") count++;
    }
    if (count !== 1) return null;
    const header = req.get("Authorization");
    if (typeof header !== "string" || header.length > 520) return null;
    const match = /^Bearer +([A-Za-z0-9._~+/-]+=*)(?![\s\S])/i.exec(header);
    return match?.[1] ?? null;
}

export function createAuthenticationMiddleware(useCase: AuthenticateApiKeyUseCase): RequestHandler {
    return (req, res, next) => {
        // Never trust a previously populated context or client-supplied tenant ID.
        delete res.locals.auth;
        res.setHeader("Cache-Control", "no-store");
        const rawKey = readBearerToken(req);
        void useCase.execute(rawKey).then((context) => {
            // The Jobs controller consumes res.locals.auth.tenantId.
            res.locals.auth = Object.freeze(context);
            next();
        }, (error: unknown) => {
            if (error instanceof InvalidCredentialsError) {
                res.setHeader("WWW-Authenticate", "Bearer");
                res.status(401).json({ error: { code: error.code, message: error.message } });
                return;
            }
            if (error instanceof AuthenticationUnavailableError) {
                res.status(503).json({ error: { code: error.code, message: error.message } });
                return;
            }
            // Unknown failures go to the existing global Express error handler.
            next(error);
        }).catch(next);
    };
}
