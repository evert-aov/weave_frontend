// Keep large uploads and long-running AI requests on their existing direct connection.
const backend = 'https://weavebackend-production-9161f381.up.railway.app';

export const environment = {
  production: true,
  serverBaseUrl: backend,
  apiUrl: backend + '/api',
};
