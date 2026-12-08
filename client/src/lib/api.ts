// A simple API wrapper for the Hono backend
const BASE_URL = '/api/v1';

export const api = {
  get: async (endpoint: string, options?: RequestInit) => {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
    });
    if (!response.ok) throw new Error(`API error: ${response.statusText}`);
    return response.json();
  },
  
  post: async (endpoint: string, data?: any, options?: RequestInit) => {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
      method: 'POST',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) throw new Error(`API error: ${response.statusText}`);
    return response.json();
  }
};
