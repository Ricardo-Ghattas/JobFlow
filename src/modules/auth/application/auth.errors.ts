export class InvalidCredentialsError extends Error {
    public readonly code = "UNAUTHORIZED";
    constructor() { super("Valid authentication is required."); this.name = new.target.name; }
}

export class AuthenticationUnavailableError extends Error {
    public readonly code = "AUTH_UNAVAILABLE";
    constructor() { super("Authentication is temporarily unavailable."); this.name = new.target.name; }
}

export class InvalidApiKeyInputError extends Error {
    constructor(message: string) { super(message); this.name = new.target.name; }
}

export class TenantNotFoundError extends Error {
    constructor() { super("Tenant was not found."); this.name = new.target.name; }
}
