import { type APIRequestContext, expect } from '@playwright/test';

/** Adds an artifact, and gives its id. */
export async function add(
  request: APIRequestContext,
  html: string,
  /** Of one that is there already, which then gets a new version. */
  id: string = crypto.randomUUID(),
): Promise<string> {
  const response = await request.put(`/api/artifacts/${id}/file`, {
    headers: { 'content-type': 'text/html' },
    data: html,
  });
  expect(response.status()).toBe(200);
  return id;
}
