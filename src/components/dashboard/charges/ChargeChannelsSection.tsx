import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageSquareShare, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import { useChargeChannels } from "@/hooks/use-charges";
import { saveChargeChannelsFn, testChargeChannelFn } from "@/lib/glpi/charges.functions";
import { isSlackChannelUrl, SLACK_MEMBER_ID } from "@/lib/glpi/slack";
import { webhookKind } from "@/lib/glpi/webhook";
import { uniqueSorted, useDashboard } from "../shared";

interface Draft {
  slack: string;
  teams: string;
  mentions: Record<string, string>;
}
const EMPTY: Draft = { slack: "", teams: "", mentions: {} };

/** Configurações → Avisos → Canais de cobrança: Slack, Teams e quem mencionar. */
export function ChargeChannelsSection() {
  const { allTickets } = useDashboard();
  const q = useChargeChannels();
  const saved = q.data?.admin ?? EMPTY;
  const [draft, setDraft] = React.useState<Draft>(saved);
  React.useEffect(() => setDraft(q.data?.admin ?? EMPTY), [q.data?.admin]);
  const save = useServerFn(saveChargeChannelsFn);
  const test = useServerFn(testChargeChannelFn);
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState<"save" | "slack" | "teams" | null>(null);
  const technicians = React.useMemo(
    () =>
      uniqueSorted([...allTickets.map((t) => t.technician), ...Object.keys(saved.mentions)]).filter(
        (t) => t !== "Não atribuído",
      ),
    [allTickets, saved.mentions],
  );

  const run = async (what: "save" | "slack" | "teams", action: () => Promise<string>) => {
    setBusy(what);
    try {
      toast.success(await action());
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const submit = () => {
    const slack = draft.slack.trim();
    const teams = draft.teams.trim();
    if (slack && !isSlackChannelUrl(slack))
      return toast.error("O link do Slack deve começar com https://hooks.slack.com/services/.");
    if (teams && webhookKind(teams) !== "teams")
      return toast.error("Use uma URL HTTPS de webhook do Microsoft Teams.");
    const mentions = Object.fromEntries(
      Object.entries(draft.mentions)
        .map(([name, id]) => [name, id.trim().toUpperCase()])
        .filter(([, id]) => id),
    );
    const wrong = Object.keys(mentions).find((name) => !SLACK_MEMBER_ID.test(mentions[name]));
    if (wrong)
      return toast.error(`ID do Slack inválido para ${wrong}.`, {
        description: "Ele começa com U ou W, como U012AB3CD. Não é o nome nem o e-mail.",
      });
    return run("save", async () => {
      await save({ data: { slack, teams, mentions } });
      await qc.invalidateQueries({ queryKey: ["charges", "channels"] });
      return "Canais de cobrança salvos.";
    });
  };

  const channel = (kind: "slack" | "teams", label: string, placeholder: string, hint: string) => (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <Input
          aria-label={label}
          value={draft[kind]}
          onChange={(e) => setDraft({ ...draft, [kind]: e.target.value })}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
        />
        <Button
          variant="outline"
          disabled={!!busy || !saved[kind] || draft[kind].trim() !== saved[kind]}
          title={saved[kind] ? "Envia uma mensagem de teste ao canal salvo" : "Salve o canal antes"}
          onClick={() =>
            run(kind, async () => {
              await test({ data: { channel: kind } });
              return `Teste enviado ao ${kind === "slack" ? "Slack" : "Teams"}.`;
            })
          }
        >
          {busy === kind ? <Spinner /> : <Send />} Testar
        </Button>
      </div>
    </Field>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquareShare className="h-4 w-4 text-brand" /> Canais de cobrança
        </CardTitle>
        <CardDescription>
          Para onde vai a mensagem ao clicar em Cobrar. Os links ficam só no servidor; quem cobra vê
          apenas o botão de envio.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {q.isLoading ? (
          <Spinner />
        ) : (
          <>
            <div className="grid items-start gap-4 xl:grid-cols-2">
              {channel(
                "slack",
                "Canal do Slack",
                "https://hooks.slack.com/services/…",
                "Em api.slack.com/apps: Create New App → Incoming Webhooks → Add New Webhook. Escolha o canal e copie o link.",
              )}
              {channel(
                "teams",
                "Canal do Teams (opcional)",
                "https://….webhook.office.com/…",
                "Link do webhook de entrada do canal.",
              )}
            </div>
            {technicians.length > 0 && (
              <details className="group rounded-lg border">
                <summary className="cursor-pointer rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                  Mencionar o técnico no Slack ({Object.keys(saved.mentions).length} de{" "}
                  {technicians.length})
                </summary>
                <div className="space-y-3 border-t p-3">
                  <p className="text-xs text-muted-foreground">
                    Com o ID, o técnico recebe a notificação da cobrança. No Slack, abra o perfil da
                    pessoa, clique em ⋮ e em “Copiar ID do membro”. Ela precisa estar no canal.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {technicians.map((name) => (
                      <Field key={name} label={name}>
                        <Input
                          value={draft.mentions[name] ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              mentions: { ...draft.mentions, [name]: e.target.value },
                            })
                          }
                          placeholder="U012AB3CD"
                          spellCheck={false}
                          autoComplete="off"
                        />
                      </Field>
                    ))}
                  </div>
                </div>
              </details>
            )}
            <Button onClick={submit} disabled={!!busy}>
              {busy === "save" ? <Spinner /> : <Save />} Salvar canais
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
