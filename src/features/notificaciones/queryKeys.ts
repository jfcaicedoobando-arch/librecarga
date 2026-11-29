export const notificaciones = {
  all: ["notificaciones-internas"] as const,
  internas: (userId?: string | null, organizationId?: string | null) =>
    ["notificaciones-internas", userId, organizationId ?? null] as const,
} as const;
