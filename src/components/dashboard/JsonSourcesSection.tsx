import * as React from "react";
import { useServerFn } from "@tanstack/react-start";
import { Braces, Check, Pencil, PlugZap, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { maskUrl, validateJsonUrl, type JsonSourceEntry } from "@/lib/glpi/json-source";
import { previewJsonFn } from "@/lib/glpi/json-source.functions";
import { newId } from "@/lib/glpi/widgets";
import { useDashboard } from "./shared";
import { plural } from "@/lib/utils";

/** Biblioteca de fontes JSON (ex.: um gráfico do PowerDash por técnico). URLs ficam só no servidor. */
export function JsonSourcesSection() {
  const doc = useWorkspaceDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const save = useSaveDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const preview = useServerFn(previewJsonFn);
  const items = doc.data?.data?.items ?? [];
  const [name, setName] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [team, setTeam] = React.useState("");
  const { options } = useDashboard();
  const teamList = (
    <datalist id="json-source-teams">
      {options.teams.map((t) => (
        <option key={t} value={t} />
      ))}
    </datalist>
  );
  const [editing, setEditing] = React.useState<JsonSourceEntry | null>(null);
  const [removing, setRemoving] = React.useState<JsonSourceEntry | null>(null);
  const [testing, setTesting] = React.useState<string | null>(null);

  const persist = (next: JsonSourceEntry[]) => save.mutateAsync({ items: next });

  const add = async () => {
    const v = validateJsonUrl(url);
    if (!v.ok) return toast.error(v.error);
    await persist([
      ...items,
      {
        id: newId("src"),
        name: name.trim() || v.url.host,
        url: url.trim(),
        team: team.trim() || null,
      },
    ]);
    setName("");
    setUrl("");
    setTeam("");
    toast.success("Fonte cadastrada.");
  };

  const test = async (s: JsonSourceEntry) => {
    setTesting(s.id);
    try {
      const r = await preview({ data: { sourceIds: [s.id] } });
      toast.success(
        `${s.name}: ${plural(r.rows.length, "linha")}, ${plural(r.columns.length, "coluna")}${r.name ? ` — “${r.name}”` : ""}.`,
      );
    } catch (e: any) {
      toast.error(`${s.name}: ${e?.message ?? e}`);
    } finally {
      setTesting(null);
    }
  };

  return (
    <Card id="sec-json">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Braces className="h-4 w-4 text-brand" /> Fontes JSON (PowerDash)
        </CardTitle>
        <CardDescription>
          Cadastre cada URL uma vez e reutilize em vários gráficos — inclusive combinando técnicos
          num só gráfico. As URLs (com o token) ficam guardadas no servidor e só administradores as
          veem. Informe a <b>equipe</b> da fonte (ex.: o JSON de um técnico) para que o filtro de
          equipe do painel também valha para ela.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {teamList}
        <div className="grid gap-2 md:grid-cols-[1fr_2fr_1fr_auto]">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome (ex.: Ariene)"
            maxLength={80}
          />
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…/plugins/powerdash/front/ajax/graphic.json.php?token=…"
            spellCheck={false}
            autoComplete="off"
          />
          <Input
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            placeholder="Equipe (opcional)"
            list="json-source-teams"
            maxLength={120}
            title="Equipe a que esta fonte pertence. Com ela, o filtro de equipe do painel passa a valer para esta fonte."
          />
          <Button onClick={add} disabled={!url.trim() || save.isPending}>
            <Plus /> Adicionar
          </Button>
        </div>
        {doc.isLoading ? (
          <Spinner />
        ) : !items.length ? (
          <p className="text-sm text-muted-foreground">Nenhuma fonte cadastrada.</p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {items.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                {editing?.id === s.id ? (
                  <>
                    <Input
                      className="h-8 w-48"
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    />
                    <Input
                      className="h-8 min-w-0 flex-1"
                      value={editing.url}
                      onChange={(e) => setEditing({ ...editing, url: e.target.value })}
                      spellCheck={false}
                    />
                    <Input
                      className="h-8 w-44"
                      value={editing.team ?? ""}
                      placeholder="Equipe (opcional)"
                      list="json-source-teams"
                      onChange={(e) => setEditing({ ...editing, team: e.target.value })}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Salvar"
                      onClick={async () => {
                        const v = validateJsonUrl(editing.url);
                        if (!v.ok) return toast.error(v.error);
                        await persist(
                          items.map((x) =>
                            x.id === s.id
                              ? {
                                  ...editing,
                                  name: editing.name.trim() || v.url.host,
                                  url: editing.url.trim(),
                                  team: editing.team?.trim() || null,
                                }
                              : x,
                          ),
                        );
                        setEditing(null);
                      }}
                    >
                      <Check />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Cancelar"
                      onClick={() => setEditing(null)}
                    >
                      <X />
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand">
                      <Braces className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-medium">
                        {s.name}
                        {s.team ? (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
                            {s.team}
                          </span>
                        ) : (
                          <span
                            className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-normal text-muted-foreground"
                            title="Sem equipe: o filtro de equipe não se aplica a esta fonte (a menos que o JSON tenha coluna de equipe)."
                          >
                            sem equipe
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground" title="Token oculto">
                        {maskUrl(s.url)}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => test(s)}
                      disabled={testing === s.id}
                    >
                      {testing === s.id ? <Spinner /> : <PlugZap />} Testar
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Editar"
                      onClick={() => setEditing(s)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remover"
                      onClick={() => setRemoving(s)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Remover fonte?"
        description={`Gráficos que usam “${removing?.name}” deixarão de exibir os dados dela.`}
        confirmLabel="Remover"
        onConfirm={() => persist(items.filter((x) => x.id !== removing!.id))}
      />
    </Card>
  );
}
