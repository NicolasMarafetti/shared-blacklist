/** Réponses et erreurs de l'API. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return json({ error: err.code, message: err.message }, err.status);
  }
  console.error(err);
  return json({ error: "server_error", message: "Erreur interne." }, 500);
}

/** Enveloppe un gestionnaire : toute erreur devient une réponse JSON propre. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

/** Lit un corps JSON en refusant ce qui dépasse maxBytes. */
export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<unknown> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > maxBytes) throw new ApiError(413, "too_large", "Requête trop grosse.");
  const text = await req.text();
  if (text.length > maxBytes) throw new ApiError(413, "too_large", "Requête trop grosse.");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "bad_json", "JSON invalide.");
  }
}

/** Adresse du client (Vercel met la vraie en tête de x-forwarded-for). */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
