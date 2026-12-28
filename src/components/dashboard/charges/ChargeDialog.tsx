import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Mail, MessageSquareShare, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import {
  CHARGES_QUERY_KEY,
  useChargeConfig,
  useChargeRecords,
  useChargeWebhook,
} from "@/hooks/use-charges";
import {
  batchChargeMessage,
  CHANNEL_LABELS,
  chargeMessage,
  chargeStatus,
  mailtoLink,
  type ChargeCandidate,
  type ChargeChannel,
} from "@/lib/glpi/charges";
import { recordChargesFn, sendChargeWebhookFn } from "@/lib/glpi/charges.functions";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import { useDashboard } from "../shared";
import { ChargeLevelBadge } from "./ChargeBadge";
import { plural } from "@/lib/utils";

export interface ChargeRequest {
  items: ChargeCandidate[];
  /** Destinatário exibido na saudação do lote (técnico ou equipe). */
  recipient?: string;
}

const ChargeContext = React.createContext<(r: ChargeRequest) => void>(() => undefined);

/** Abre a janela de cobrança de um ou vários chamados. */
export function useCharge() {
  return React.useContext(ChargeContext);
}

export function ChargeProvider({ children }: { children: React.ReactNode }) {
  const [req, setReq] = React.useState<ChargeRequest | null>(null);
  return (
    <ChargeContext.Provider value={setReq}>
      {children}
      {req && <ChargeDialog request={req} onClose={() => setReq(null)} />}
    </ChargeContext.Provider>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // navegadores sem permissão de área de transferência (ex.: http fora de localhost)
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) throw new Error("O navegador não permitiu copiar.");
  }
}

function ChargeDialog({ request, onClose }: { request: ChargeRequest; onClose: () => void }) {
  const { glpiBaseUrl } = useDashboard();
  const cfg = useChargeConfig();
  const { byTicket } = useChargeRecords();
  const webhook = useChargeWebhook();
  const qc = useQueryClient();
  const record = useServerFn(recordChargesFn);
  const sendWebhook = useServerFn(sendChargeWebhookFn);
  const { items } = request;
  const single = items.length === 1;
  const recipient =
    request.recipient ??
    (new Set(items.map((c) => c.ticket.technician)).size === 1
      ? items[0].ticket.technician
      : "equipe");

  const initial = React.useMemo(
    () =>
      single
        ? chargeMessage(items[0], cfg, glpiTicketUrl(glpiBaseUrl, items[0].ticket.id))
        : batchChargeMessage(items, cfg, (id) => glpiTicketUrl(glpiBaseUrl, id), recipient),
    [items, cfg, glpiBaseUrl, single, recipient],
  );
  const [text, setText] = React.useState(initial);
  React.useEffect(() => setText(initial), [initial]);
  const [to, setTo] = React.useState("");
  const [busy, setBusy] = React.useState<ChargeChannel | null>(null);

  const subject = single
    ? `Cobrança do chamado #${items[0].ticket.id} – ${items[0].ticket.title}`
    : `Cobrança de ${items.length} chamados – ${recipient}`;
  const payload = items.map((c) => ({
    ticketId: c.ticket.id,
    technician: c.ticket.technician,
    team: c.ticket.team,
  }));
  const recent = items
    .map((c) => ({ c, rec: byTicket.get(c.ticket.id) }))
    .filter((x) => x.rec && chargeStatus(x.rec, cfg)?.recent);

  const done = async (channel: ChargeChannel) => {
    await qc.invalidateQueries({ queryKey: CHARGES_QUERY_KEY });
    toast.success(
      `Cobrança registrada (${CHANNEL_LABELS[channel]}) · ${plural(items.length, "chamado")}.`,
    );
    onClose();
  };

  const run = async (channel: ChargeChannel, action: () => Promise<void>) => {
    setBusy(channel);
    try {
      await action();
      await done(channel);
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {single ? `Cobrar chamado #${items[0].ticket.id}` : `Cobrar ${items.length} chamados`}
          </DialogTitle>
          <DialogDescription>
            {single
              ? `${items[0].ticket.title} · ${items[0].ticket.team} · ${items[0].ticket.technician}`
              : `Mensagem única para ${recipient}. Edite à vontade antes de enviar.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {recent.length > 0 && (
            <Notice variant="warning" title="Cobrado recentemente">
              {recent.slice(0, 4).map(({ c, rec }) => (
                <div key={c.ticket.id}>
                  #{c.ticket.id}: {chargeStatus(rec, cfg)!.label.toLowerCase()} por {rec!.by} (
                  {CHANNEL_LABELS[rec!.channel]})
                </div>
              ))}
              {recent.length > 4 && <div>e mais {recent.length - 4}.</div>}
            </Notice>
          )}
          {single ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <ChargeLevelBadge assessment={items[0].assessment} />
              <span className="text-muted-foreground">
                {items[0].assessment.reasons.map((r) => r.text).join(" · ")}
              </span>
            </div>
          ) : (
            <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto">
              {items.map((c) => (
                <span
                  key={c.ticket.id}
                  className="rounded-full border bg-card px-2 py-0.5 text-[11px]"
                  title={c.assessment.reasons.map((r) => r.text).join("\n")}
                >
                  #{c.ticket.id}
                </span>
              ))}
            </div>
          )}
          <Field label="Mensagem">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={single ? 11 : 13}
              maxLength={8000}
              className="w-full resize-y rounded-lg border border-input bg-card p-3 font-mono text-[13px] leading-relaxed shadow-xs focus-visible:border-brand focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand/15"
            />
          </Field>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              disabled={text === initial}
              onClick={() => setText(initial)}
            >
              <RotateCcw /> Restaurar modelo
            </Button>
          </div>
          <Field label="E-mail do destinatário (opcional, para o botão de e-mail)">
            <Input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="tecnico@pontestur.com.br"
            />
          </Field>
        </DialogBody>
        <DialogFooter className="flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!!busy || !text.trim()}
            onClick={() =>
              run("email", async () => {
                window.location.href = mailtoLink(to, subject, text);
                await record({ data: { channel: "email", items: payload } });
              })
            }
          >
            {busy === "email" ? <Spinner /> : <Mail />} Abrir e-mail
          </Button>
          <Button
            variant="outline"
            disabled={!!busy || !text.trim() || !webhook.data?.configured}
            title={
              webhook.data?.configured
                ? `Enviar ao canal do ${webhook.data.kind === "slack" ? "Slack" : "Teams"}`
                : "Configure um canal do Teams/Slack em Configurações → Avisos"
            }
            onClick={() =>
              run("webhook", async () => {
                await sendWebhook({ data: { title: subject, text, items: payload } });
              })
            }
          >
            {busy === "webhook" ? <Spinner /> : <MessageSquareShare />} Enviar ao{" "}
            {webhook.data?.kind === "slack" ? "Slack" : "Teams"}
          </Button>
          <Button
            disabled={!!busy || !text.trim()}
            onClick={() =>
              run("copy", async () => {
                await copyText(text);
                await record({ data: { channel: "copy", items: payload } });
              })
            }
          >
            {busy === "copy" ? <Spinner /> : <Copy />} Copiar texto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
