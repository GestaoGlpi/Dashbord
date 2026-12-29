import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Hash, Mail, MessageSquareShare, RotateCcw } from "lucide-react";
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
  useChargeChannels,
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
import { recordChargesFn, sendChargeFn } from "@/lib/glpi/charges.functions";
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
  const { glpiBaseUrl, isAdmin } = useDashboard();
  const cfg = useChargeConfig();
  const { byTicket } = useChargeRecords();
  const channels = useChargeChannels().data;
  const qc = useQueryClient();
  const record = useServerFn(recordChargesFn);
  const send = useServerFn(sendChargeFn);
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

  const sendTo = (channel: "slack" | "teams") =>
    run(channel, async () => {
      await send({ data: { channel, title: subject.slice(0, 200), text, items: payload } });
    });
  const technicians = Array.from(new Set(items.map((c) => c.ticket.technician)));
  const unmentioned = technicians.filter((t) => !channels?.mentioned.includes(t));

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
          {channels?.slack && (
            <p className="text-xs text-muted-foreground">
              {unmentioned.length === 0
                ? `No Slack, ${technicians.join(", ")} ${technicians.length > 1 ? "recebem" : "recebe"} a menção.`
                : `No Slack, a mensagem vai para o canal sem mencionar ${unmentioned.join(", ")}: falta o ID em Configurações → Avisos.`}
            </p>
          )}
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
          {channels?.teams && (
            <Button
              variant="outline"
              disabled={!!busy || !text.trim()}
              onClick={() => sendTo("teams")}
            >
              {busy === "teams" ? <Spinner /> : <MessageSquareShare />} Enviar ao Teams
            </Button>
          )}
          <Button
            variant="outline"
            disabled={!!busy || !text.trim() || !channels}
            onClick={() =>
              channels?.slack
                ? sendTo("slack")
                : toast.info("O canal do Slack ainda não foi configurado.", {
                    description: isAdmin
                      ? "Cole o link do canal em Configurações → Avisos → Canais de cobrança."
                      : "Peça a um administrador para configurar em Configurações → Avisos.",
                  })
            }
          >
            {busy === "slack" ? <Spinner /> : <Hash />} Enviar ao Slack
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
