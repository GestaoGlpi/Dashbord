import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "./server/auth.server";
import { audit, readSetting, writeSetting } from "./server/db.server";
import { MAX_VIEWS, savedViewSchema, type SavedView } from "./views";

const SHARED = "views:shared";
const mineKey = (userId: string) => `views:user:${userId}`;

/** Visões do próprio usuário e as compartilhadas pelos administradores. */
export const listViewsFn = createServerFn({ method: "GET" }).handler(async () => {
  const me = requireUser("viewer");
  return {
    mine: readSetting<SavedView[]>(mineKey(me.id)) ?? [],
    shared: readSetting<SavedView[]>(SHARED) ?? [],
  };
});

/** Grava uma visão. Pessoais: cada um as suas; compartilhadas: só administradores. */
export const saveViewFn = createServerFn({ method: "POST" })
  .validator(z.object({ shared: z.boolean(), view: savedViewSchema }))
  .handler(async ({ data }) => {
    const me = requireUser(data.shared ? "admin" : "viewer");
    const key = data.shared ? SHARED : mineKey(me.id);
    const list = (readSetting<SavedView[]>(key) ?? []).filter((v) => v.id !== data.view.id);
    if (list.length >= MAX_VIEWS)
      throw new Error(`Limite de ${MAX_VIEWS} visões atingido. Exclua alguma antes.`);
    writeSetting(key, [...list, data.view]);
    if (data.shared) audit(me.id, me.label, "view_shared", data.view.name);
    return { ok: true as const };
  });

export const deleteViewFn = createServerFn({ method: "POST" })
  .validator(z.object({ shared: z.boolean(), id: z.string().max(60) }))
  .handler(async ({ data }) => {
    const me = requireUser(data.shared ? "admin" : "viewer");
    const key = data.shared ? SHARED : mineKey(me.id);
    const list = readSetting<SavedView[]>(key) ?? [];
    const gone = list.find((v) => v.id === data.id);
    writeSetting(
      key,
      list.filter((v) => v.id !== data.id),
    );
    if (data.shared && gone) audit(me.id, me.label, "view_removed", gone.name);
    return { ok: true as const };
  });
