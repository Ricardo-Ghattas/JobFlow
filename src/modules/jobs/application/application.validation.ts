import { InvalidApplicationInputError } from "./application.errors.js";

// PostgreSQL signed integer maximum.
const MAX_INT = 2_147_483_647;

export function validateId(value: number, fieldName: string): void {
    // Identifiers must be positive integers within the database range.
    if (!Number.isInteger(value) || value < 1 || value > MAX_INT) {
        throw new InvalidApplicationInputError(
            `${fieldName} must be a valid positive integer.`
        );
    }
}

export function validateLimit(limit: number): void {
    // Restrict page size to avoid excessive queries.
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new InvalidApplicationInputError(
            "Limit must be an integer between 1 and 100."
        );
    }
}

export function validateJobType(type: string): void {
    // Job types use lowercase letters, digits and underscores.
    if (
        typeof type !== "string" ||
        type.length < 1 ||
        type.length > 100 ||
        !/^[a-z][a-z0-9_]*$/.test(type)
    ) {
        throw new InvalidApplicationInputError("Invalid job type.");
    }
}
