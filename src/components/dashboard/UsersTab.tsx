import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import {
  createResetLink,
  deleteUser,
  listUsers,
  manageAccess,
  updateDisplayName,
  verifyUserEmail,
  type Role,
  type UserSummary,
} from "@/lib/access";
import { fmtDateTime } from "@/lib/glpi/metrics";
import { ACTIVITY_LABELS, listActivity, recordActivity } from "@/lib/workspace";
import { downloadCsv } from "@/lib/glpi/csv";
import { SectionTitle, useDashboard, useScreenCsv } from "./shared";
import { plural } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  admin: "Administrador",
  viewer: "Visualizador",
  none: "Sem acesso",
};

export function UsersTab() {
  const { user: me } = useDashboard();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["users"], queryFn: listUsers });
  const [editingName, setEditingName] = React.useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = React.useState<UserSummary | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ["users"] });

  const users = q.data ?? [];
  useScreenCsv("dos usuários", users.length, () => {
    downloadCsv(
      "usuarios.csv",
      ["Nome", "E-mail", "Perfil", "E-mail confirmado", "Domínio permitido", "Criado em"],
      users.map((u) => [
        u.name,
        u.email,
        ROLE_LABEL[u.role ?? "none"],
        u.emailVerified ? "Sim" : "Não",
        u.allowedDomain ? "Sim" : "Não",
        fmtDateTime(u.createdAt),
      ]),
    );
    void recordActivity("export_csv", "Usuários", { rows: users.length });
  });

  const changeRole = async (u: UserSummary, role: Role | "none") => {
    try {
      await manageAccess(u.id, role);
      toast.success(`Acesso de ${u.name || u.email} alterado para ${ROLE_LABEL[role]}.`);
      await reload();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao alterar acesso.");
    }
  };

  const saveName = async () => {
    if (!editingName) return;
    try {
      await updateDisplayName(editingName.id, editingName.name);
      setEditingName(null);
      await reload();
    } catch (e: any) {
      toast.error(e?.message);
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Usuários"
        description="Nome, e-mail e permissões. O último administrador não pode ser removido nem excluído."
        actions={
          <Button variant="outline" onClick={reload}>
            <RefreshCw /> Atualizar lista
          </Button>
        }
      />
      <Card>
        {q.isLoading ? (
          <div className="flex items-center gap-2 p-6 text-muted-foreground">
            <Spinner /> Carregando…
          </div>
        ) : q.error ? (
          <p className="p-6 text-sm text-danger">{(q.error as Error).message}</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Nome</TH>
                <TH>E-mail</TH>
                <TH>Perfil</TH>
                <TH>Criado em</TH>
                <TH />
              </tr>
            </THead>
            <TBody>
              {q.data!.map((u) => (
                <TR key={u.id}>
                  <TD>
                    {editingName?.id === u.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          className="h-8"
                          value={editingName.name}
                          maxLength={120}
                          autoFocus
                          onChange={(e) => setEditingName({ ...editingName, name: e.target.value })}
                          onKeyDown={(e) => e.key === "Enter" && saveName()}
                        />
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={saveName}
                          aria-label="Salvar nome"
                        >
                          <Check />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => setEditingName(null)}
                          aria-label="Cancelar"
                        >
                          <X />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{u.name || "—"}</span>
                        {u.id === me.id && <Badge variant="muted">você</Badge>}
                        <button
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => setEditingName({ id: u.id, name: u.name })}
                          aria-label="Alterar nome"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </TD>
                  <TD>
                    <div>{u.email}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {u.emailVerified ? (
                        <Badge variant="success">e-mail confirmado</Badge>
                      ) : (
                        <button
                          className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning hover:underline"
                          title="Confirmar manualmente"
                          onClick={async () => {
                            await verifyUserEmail(u.id);
                            toast.success("E-mail confirmado.");
                            await reload();
                          }}
                        >
                          e-mail não confirmado · confirmar
                        </button>
                      )}
                      {!u.allowedDomain && (
                        <Badge variant="danger">fora do domínio permitido</Badge>
                      )}
                    </div>
                  </TD>
                  <TD className="min-w-44">
                    <Select
                      aria-label="Perfil"
                      value={u.role ?? "none"}
                      onChange={(v) => changeRole(u, v as Role | "none")}
                      options={[
                        { value: "admin", label: "Administrador" },
                        { value: "viewer", label: "Visualizador" },
                        { value: "none", label: "Sem acesso" },
                      ]}
                    />
                  </TD>
                  <TD className="whitespace-nowrap">{fmtDateTime(u.createdAt)}</TD>
                  <TD className="whitespace-nowrap text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Gerar link de redefinição de senha"
                      onClick={async () => {
                        try {
                          const { link } = await createResetLink(u.id);
                          await navigator.clipboard.writeText(link).catch(() => undefined);
                          toast.success(
                            "Link de redefinição copiado (vale 24 h). Envie à pessoa por um canal seguro.",
                            { description: link, duration: 15000 },
                          );
                        } catch (e: any) {
                          toast.error(e?.message);
                        }
                      }}
                    >
                      <KeyRound />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={u.id === me.id}
                      onClick={() => setRemoving(u)}
                      title={
                        u.id === me.id ? "Você não pode excluir a própria conta" : "Excluir conta"
                      }
                    >
                      <Trash2 />
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Excluir conta definitivamente?"
        description={`A conta de ${removing?.name || removing?.email} será excluída. Esta ação não pode ser desfeita.`}
        confirmLabel="Excluir conta"
        onConfirm={async () => {
          try {
            await deleteUser(removing!.id);
            toast.success("Conta excluída.");
            await reload();
          } catch (e: any) {
            toast.error(e?.message);
          }
        }}
      />
    </div>
  );
}

export function ActivityTab() {
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState("");
  const q = useQuery({ queryKey: ["activity", page], queryFn: () => listActivity(page, 100) });
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 100));
  const s = search.trim().toLowerCase();
  const items = (q.data?.items ?? []).filter(
    (e) =>
      !s ||
      [e.actorLabel, ACTIVITY_LABELS[e.action] ?? e.action, e.action, e.target]
        .join(" ")
        .toLowerCase()
        .includes(s),
  );
  useScreenCsv("das atividades", items.length, () => {
    downloadCsv(
      pages > 1 ? `atividades-pagina-${page}.csv` : "atividades.csv",
      ["Quando", "Quem", "Ação", "Item afetado", "Detalhes"],
      items.map((e) => [
        fmtDateTime(e.createdAt),
        e.actorLabel ?? "",
        ACTIVITY_LABELS[e.action] ?? e.action,
        e.target ?? "",
        Object.keys(e.details ?? {}).length ? JSON.stringify(e.details) : "",
      ]),
    );
    if (pages > 1) toast.info(`O arquivo tem só a página ${page} de ${pages}, como na tela.`);
    void recordActivity("export_csv", "Atividades", { rows: items.length });
  });

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Atividades"
        description="Histórico de ações registradas, mais recentes primeiro. Sem conteúdo integral de documentos nem credenciais."
        actions={
          <>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="w-64 pl-8"
                placeholder="Buscar nesta página…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" onClick={() => q.refetch()}>
              <RefreshCw /> Atualizar
            </Button>
          </>
        }
      />
      <Card>
        {q.isLoading ? (
          <div className="flex items-center gap-2 p-6 text-muted-foreground">
            <Spinner /> Carregando…
          </div>
        ) : !items.length ? (
          <p className="p-6 text-sm text-muted-foreground">Nenhuma atividade encontrada.</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Quando</TH>
                <TH>Quem</TH>
                <TH>Ação</TH>
                <TH>Item afetado</TH>
                <TH>Detalhes</TH>
              </tr>
            </THead>
            <TBody>
              {items.map((e) => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap">{fmtDateTime(e.createdAt)}</TD>
                  <TD>{e.actorLabel ?? "—"}</TD>
                  <TD>{ACTIVITY_LABELS[e.action] ?? e.action}</TD>
                  <TD className="text-xs">{e.target ?? "—"}</TD>
                  <TD className="font-mono text-xs text-muted-foreground">
                    {Object.keys(e.details ?? {}).length ? JSON.stringify(e.details) : "—"}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="flex items-center justify-between border-t p-3 text-sm">
          <span className="text-muted-foreground">
            Página {page} de {pages} · {plural(q.data?.total ?? 0, "registro")}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft /> Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Próxima <ChevronRight />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
