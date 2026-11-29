import { db } from "./catalogue";

export async function requestAftercare(id: string, action: "refill" | "cancel") {
  if (!db) throw Error("VOXX account connection unavailable.");
  const token = (await db.auth.getSession()).data.session?.access_token;
  if (!token) throw Error("Sign in to request aftercare.");
  const response = await fetch("/api/aftercare", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ id, action }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error ?? "Request could not be completed.");
  return result.status as string;
}
