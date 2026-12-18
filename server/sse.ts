import type { Response } from 'express';

const householdClients = new Map<string, Set<Response>>();

export function addSseClient(householdId: string, res: Response): () => void {
  let set = householdClients.get(householdId);
  if (!set) {
    set = new Set();
    householdClients.set(householdId, set);
  }
  set.add(res);

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  return () => {
    clearInterval(keepAlive);
    const current = householdClients.get(householdId);
    if (current) {
      current.delete(res);
      if (current.size === 0) {
        householdClients.delete(householdId);
      }
    }
  };
}

export function broadcastHouseholdUpdate(
  householdId: string,
  scope: string,
  actorName?: string
): void {
  const clients = householdClients.get(householdId);
  if (!clients || clients.size === 0) return;

  const payload = JSON.stringify({
    type: 'household:updated',
    householdId,
    scope,
    actorName: actorName || 'Household member',
    updatedAt: new Date().toISOString()
  });

  for (const res of clients) {
    try {
      res.write(`event: household_update\ndata: ${payload}\n\n`);
    } catch {
      clients.delete(res);
    }
  }
}
