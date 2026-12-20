// Keep large uploads and long-running AI requests on their existing direct connection.
const backend = 'https://weave-backend-dc2s.onrender.com';

export const environment = {
  production: true,
  serverBaseUrl: backend,
  apiUrl: backend + '/api',
};
