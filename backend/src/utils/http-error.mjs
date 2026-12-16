export const requestError = (status, code, message, fieldErrors) => Object.assign(new Error(message), { status, code, fieldErrors });
