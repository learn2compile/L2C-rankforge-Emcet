/**
 * Production build. The API is reached on the same origin through the reverse proxy (for example /api/v1 -> the backend),
 * so no host name is baked into the bundle and cookies stay first-party. If the API lives on its own https origin,
 * change this one value, for example 'https://api.example.com/api/v1'. It must never point at localhost.
 */
export const environment = {
  production: true,
  apiBaseUrl: '/api/v1'
};
