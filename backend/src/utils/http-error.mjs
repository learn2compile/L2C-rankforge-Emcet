export const requestError = (status, code, message, fieldErrors) => Object.assign(new Error(message), { status, code, fieldErrors });

/** For deliberate 5xx answers whose text is written for students (for example "nothing was charged"). Unexpected errors stay masked. */
export const publicError = (status, code, message) => Object.assign(requestError(status, code, message), { expose: true });
