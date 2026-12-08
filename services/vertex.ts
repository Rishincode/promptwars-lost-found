import { GoogleAuth } from 'google-auth-library';

export type VertexCall = (
  model: string,
  method: 'generateContent' | 'embedContent',
  data: object,
) => Promise<unknown>;

export function createVertexClient(
  projectId: string,
  location: string,
): VertexCall {
  const auth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  const host =
    location === 'global'
      ? 'aiplatform.googleapis.com'
      : ['us', 'eu'].includes(location)
        ? `aiplatform.${location}.rep.googleapis.com`
        : `${location}-aiplatform.googleapis.com`;
  const publisher = `https://${host}/v1/projects/${projectId}/locations/${location}/publishers/google`;

  return async (model, method, data) => {
    const client = await auth.getClient();
    const response = await client.request({
      url: `${publisher}/models/${model}:${method}`,
      method: 'POST',
      data,
      timeout: 35_000,
    });
    return response.data;
  };
}
