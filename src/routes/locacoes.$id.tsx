import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { useI18n } from "@/lib/i18n";
import {
  useStore,
  notifyStoreChanged,
  fmtMoney,
  logAction,
  rentalAmountDueNow,
  rentalBillableDays,
  rentalDailyRate,
  rentalTotalFromDaily,
  COUPON_KIND_LABELS,
  type Coupon,
} from "@/lib/data-store";
import {
  deliverRentalFn,
  renewRentalFn,
  returnRentalFn,
  signRentalContractFn,
  uploadVehiclePhotosFn,
} from "@/server/functions/store.functions";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft,
  CheckCircle2,
  FileDown,
  Receipt,
  Car,
  User,
  Calendar,
  AlertTriangle,
  Clock,
  Wrench,
  ShieldCheck,
  Wallet,
  Upload,
  X,
} from "lucide-react";
import { generateContractPDF, generateCouponPDF } from "@/lib/pdf";
import { SignaturePad } from "@/components/signature-pad";

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Falha ao ler a imagem"));
    reader.readAsDataURL(file);
  });
}

export const Route = createFileRoute("/locacoes/$id")({
  head: () => ({
    meta: [
      { title: "Detalhes da locação — Locadora Admin" },
      { name: "description", content: "Ciclo completo da locação: histórico, status, valores e próximos passos." },
      { property: "og:title", content: "Detalhes da locação — Locadora Admin" },
      { property: "og:description", content: "Detalhes da locação." },
    ],
  }),
  component: RentalDetail,
});

function daysBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function isoToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function RentalDetail() {
  const { t, lang } = useI18n();
  const { id } = Route.useParams();
  const nav = useNavigate();
  const s = useStore();
  const r = s.rentals.find((x) => x.id === id);
  const [outInsp, setOutInsp] = useState({
    tanque: false,
    limpo: false,
    semAvarias: false,
    obs: "",
    km: "" as number | "",
  });
  const [outPhoto, setOutPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [insp, setInsp] = useState({
    tanque: false,
    limpo: false,
    semAvarias: false,
    obs: "",
    taxa: 0,
    km: "" as number | "",
  });
  const [inPhoto, setInPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [outCarPhotos, setOutCarPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [inCarPhotos, setInCarPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [renewOpen, setRenewOpen] = useState(false);
  const [renewIndefinite, setRenewIndefinite] = useState(false);
  const [renewDate, setRenewDate] = useState("");
  const [renewValor, setRenewValor] = useState<number | "">("");
  const [renewing, setRenewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [payAtPickup, setPayAtPickup] = useState<"agora" | "depois" | "">("");
  const [returnStep, setReturnStep] = useState<null | "date" | "adjust" | "pay">(null);
  const [realReturnDate, setRealReturnDate] = useState(isoToday);
  const [adjustedAluguel, setAdjustedAluguel] = useState<number | "">("");
  const [dateCorrect, setDateCorrect] = useState(true);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  if (!r)
    return (
      <div className="p-8 text-center text-muted-foreground">
        {lang === "pt" ? "Locação não encontrada." : "Verhuur niet gevonden."}
        <div className="mt-4">
          <Button asChild variant="outline">
            <Link to="/locacoes">{t("back")}</Link>
          </Button>
        </div>
      </div>
    );

  const v = s.vehicles.find((x) => x.id === r.veiculoId);
  const c = s.clients.find((x) => x.id === r.clienteId);
  const rentalCoupons = s.coupons.filter((coupon) => coupon.rentalId === r.id);

  const downloadCoupon = (coupon: Coupon, notify = true) => {
    try {
      generateCouponPDF(coupon, lang);
      logAction("admin1", `Gerou cupom PDF ${coupon.codigo}`);
      if (notify) toast.success(`${t("couponIssued")} ${coupon.codigo}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o cupom");
    }
  };

  const saida = new Date(r.dataSaida);
  const retirada = new Date(r.dataRetirada);
  const indeterminado = Boolean(r.prazoIndeterminado);
  const diasRestantes = daysBetween(today, saida);
  const duracao = indeterminado
    ? Math.max(1, daysBetween(retirada, today))
    : Math.max(1, daysBetween(retirada, saida));
  const atrasado = r.status === "entregue" && !indeterminado && diasRestantes < 0;
  const proximo = r.status === "entregue" && !indeterminado && diasRestantes >= 0 && diasRestantes <= 3;

  // Progresso do período (0-100)
  const totalMs = saida.getTime() - retirada.getTime();
  const passadoMs = today.getTime() - retirada.getTime();
  const progresso = Math.max(0, Math.min(100, totalMs > 0 ? (passadoMs / totalMs) * 100 : 0));

  // Histórico
  const clientLogs = s.logs.filter((l) => l.acao.includes(r.id.slice(0, 6))).slice(0, 20);
  const vehicleMaint = s.maintenance
    .filter((m) => m.veiculoId === r.veiculoId)
    .sort((a, b) => (a.data < b.data ? 1 : -1))
    .slice(0, 5);
  const otherRentals = s.rentals.filter((x) => x.veiculoId === r.veiculoId && x.id !== r.id).length;

  // Financeiro relacionado
  const relatedFinance = s.finance.filter(
    (f) => f.veiculoId === r.veiculoId && f.data >= r.dataRetirada,
  );
  const totalCliente = r.valorAluguel + (r.seguroValor ?? 0) + (r.caucaoValor ?? 0);
  const daily = rentalDailyRate(r);
  const suggestedAluguel = rentalTotalFromDaily(daily, r.dataRetirada, realReturnDate);
  const nextAluguel = dateCorrect
    ? r.valorAluguel
    : adjustedAluguel === ""
      ? suggestedAluguel
      : Number(adjustedAluguel);
  const dueNow = rentalAmountDueNow(r, { valorAluguel: nextAluguel, taxa: Number(insp.taxa) || 0 });
  const adjustedDays = rentalBillableDays(r.dataRetirada, dateCorrect ? r.dataSaida : realReturnDate);

  const markDelivered = async () => {
    if (outInsp.km === "" || Number(outInsp.km) < 0) {
      toast.error("Informe a quilometragem atual do odômetro.");
      return;
    }
    if (!outPhoto) {
      toast.error("Anexe a foto do odômetro na retirada.");
      return;
    }
    if (outCarPhotos.length === 0) {
      toast.error("Anexe ao menos uma foto do veículo na retirada.");
      return;
    }
    if (!r.contratoAssinaturaUrl) {
      toast.error(t("signatureRequired"));
      return;
    }
    const invoiceOpen = r.pagamentoStatus !== "pago";
    if (invoiceOpen && !payAtPickup) {
      toast.error(t("choosePaymentMoment"));
      return;
    }
    const pagarAgora = invoiceOpen ? payAtPickup === "agora" : true;
    setBusy(true);
    try {
      const odoImage = await fileToDataUrl(outPhoto.file);
      const carImages = await Promise.all(outCarPhotos.map((p) => fileToDataUrl(p.file)));
      const uploaded = await uploadVehiclePhotosFn({ data: { images: [odoImage, ...carImages] } });
      const kmFotoUrl = uploaded.urls[0];
      const fotos = uploaded.urls.slice(1);
      if (!kmFotoUrl || fotos.length === 0) throw new Error("Falha no upload das fotos da retirada");
      const delivered = await deliverRentalFn({
        data: {
          id: r.id,
          pagarAgora,
          inspection: {
            tanque: outInsp.tanque,
            limpo: outInsp.limpo,
            semAvarias: outInsp.semAvarias,
            obs: outInsp.obs,
            km: Number(outInsp.km),
            kmFotoUrl,
            fotos,
          },
        },
      });
      notifyStoreChanged();
      toast.success(
        delivered.coupon ? `${t("delivered")} · ${delivered.coupon.codigo}` : t("delivered"),
      );
      if (delivered.coupon) downloadCoupon(delivered.coupon, false);
      URL.revokeObjectURL(outPhoto.preview);
      outCarPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
      setOutPhoto(null);
      setOutCarPhotos([]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a locação");
    } finally {
      setBusy(false);
    }
  };

  const startReturnWizard = () => {
    if (insp.km === "" || Number(insp.km) < 0) {
      toast.error("Informe a quilometragem atual do odômetro.");
      return;
    }
    if (!inPhoto) {
      toast.error("Anexe a foto do odômetro na devolução.");
      return;
    }
    if (inCarPhotos.length === 0) {
      toast.error("Anexe ao menos uma foto do veículo na devolução.");
      return;
    }
    setRealReturnDate(isoToday());
    setAdjustedAluguel("");
    setDateCorrect(true);
    setReturnStep("date");
  };

  const submitReturn = async (dataCorreta: boolean) => {
    if (!inPhoto) return;
    const nextSaida = dataCorreta ? r.dataSaida : realReturnDate;
    if (!dataCorreta) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(realReturnDate)) {
        toast.error(t("realReturnDate"));
        return;
      }
      if (realReturnDate < r.dataRetirada) {
        toast.error(
          lang === "pt"
            ? "A devolução não pode ser antes da retirada."
            : "Retour kan niet vóór ophalen zijn.",
        );
        return;
      }
    }
    const daily = rentalDailyRate(r);
    const nextAluguel = dataCorreta
      ? r.valorAluguel
      : adjustedAluguel === ""
        ? rentalTotalFromDaily(daily, r.dataRetirada, nextSaida)
        : Number(adjustedAluguel);
    setBusy(true);
    try {
      const odoImage = await fileToDataUrl(inPhoto.file);
      const carImages = await Promise.all(inCarPhotos.map((p) => fileToDataUrl(p.file)));
      const uploaded = await uploadVehiclePhotosFn({ data: { images: [odoImage, ...carImages] } });
      const kmFotoUrl = uploaded.urls[0];
      const fotos = uploaded.urls.slice(1);
      if (!kmFotoUrl || fotos.length === 0) throw new Error("Falha no upload das fotos da devolução");
      const returned = await returnRentalFn({
        data: {
          id: r.id,
          dataCorreta,
          dataSaidaReal: dataCorreta ? undefined : nextSaida,
          valorAluguelAjustado: dataCorreta ? undefined : nextAluguel,
          confirmarPagamento: true,
          inspection: {
            tanque: insp.tanque,
            limpo: insp.limpo,
            semAvarias: insp.semAvarias,
            obs: insp.obs,
            taxa: insp.taxa,
            km: Number(insp.km),
            kmFotoUrl,
            fotos,
          },
        },
      });
      notifyStoreChanged();
      toast.success(
        returned.coupon ? `${t("returned")} · ${returned.coupon.codigo}` : t("returned"),
      );
      if (returned.coupon) downloadCoupon(returned.coupon, false);
      URL.revokeObjectURL(inPhoto.preview);
      inCarPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
      setInPhoto(null);
      setInCarPhotos([]);
      setReturnStep(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível fechar a locação");
    } finally {
      setBusy(false);
    }
  };

  const openRenew = () => {
    setRenewIndefinite(Boolean(r.prazoIndeterminado));
    setRenewDate(r.dataSaida);
    setRenewValor("");
    setRenewOpen(true);
  };

  const saveSignature = async (dataUrl: string) => {
    setSigning(true);
    try {
      const uploaded = await uploadVehiclePhotosFn({ data: { images: [dataUrl] } });
      const assinaturaUrl = uploaded.urls[0];
      if (!assinaturaUrl) throw new Error("Falha no upload da assinatura");
      await signRentalContractFn({ data: { id: r.id, assinaturaUrl } });
      notifyStoreChanged();
      toast.success(t("contractSigned"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a assinatura");
    } finally {
      setSigning(false);
    }
  };

  const saveRenewal = async () => {
    if (!renewIndefinite && !renewDate) {
      toast.error(lang === "pt" ? "Informe a nova data de devolução." : "Vul de nieuwe retourdatum in.");
      return;
    }
    setRenewing(true);
    try {
      const renewed = await renewRentalFn({
        data: {
          id: r.id,
          prazoIndeterminado: renewIndefinite,
          dataSaida: renewIndefinite ? undefined : renewDate,
          valor: renewValor === "" ? undefined : Number(renewValor),
        },
      });
      notifyStoreChanged();
      toast.success(
        renewed.coupon
          ? `${lang === "pt" ? "Aluguel renovado" : "Huur verlengd"} · ${renewed.coupon.codigo}`
          : lang === "pt"
            ? "Aluguel renovado."
            : "Huur verlengd.",
      );
      if (renewed.coupon) downloadCoupon(renewed.coupon, false);
      setRenewOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível renovar");
    } finally {
      setRenewing(false);
    }
  };

  const statusLabel = r.status === "pendente" ? t("pending") : r.status === "entregue" ? t("delivered") : t("returned");

  const nextSteps: { icon: typeof CheckCircle2; text: string; tone: "primary" | "warn" | "muted"; action?: () => void; cta?: string }[] = [];
  if (r.status === "pendente") {
    nextSteps.push({
      icon: CheckCircle2,
      text:
        lang === "pt"
          ? "Preencha a vistoria de retirada com km, foto do odômetro e fotos do carro"
          : "Vul de uitgifte-inspectie in met km, tellerfoto en foto's van de auto",
      tone: "primary",
    });
    nextSteps.push({
      icon: FileDown,
      text: r.contratoAssinaturaUrl
        ? lang === "pt"
          ? "Contrato assinado — pode entregar o veículo"
          : "Contract getekend — voertuig mag worden afgeleverd"
        : lang === "pt"
          ? "Vire o iPad e peça ao cliente para assinar o contrato"
          : "Draai de iPad om en laat de klant het contract tekenen",
      tone: r.contratoAssinaturaUrl ? "muted" : "primary",
    });
  }
  if (r.status === "entregue") {
    if (atrasado) {
      nextSteps.push({
        icon: AlertTriangle,
        text: lang === "pt"
          ? `Contatar cliente — devolução atrasada em ${Math.abs(diasRestantes)}d`
          : `Contact klant — retour ${Math.abs(diasRestantes)}d te laat`,
        tone: "warn",
      });
    } else if (proximo) {
      nextSteps.push({
        icon: Clock,
        text: lang === "pt"
          ? `Preparar devolução em ${diasRestantes}d`
          : `Retour voorbereiden over ${diasRestantes}d`,
        tone: "primary",
      });
    }
    nextSteps.push({
      icon: Calendar,
      text: lang === "pt" ? "Renovar o prazo se a cliente continuar com o carro" : "Verleng de termijn als de klant de auto houdt",
      tone: "primary",
      action: openRenew,
      cta: t("renewRental"),
    });
    nextSteps.push({
      icon: ShieldCheck,
      text: lang === "pt" ? "Fazer vistoria de devolução ao receber o veículo" : "Voer retour-inspectie uit bij ontvangst",
      tone: "muted",
    });
    if (r.caucaoValor) {
      nextSteps.push({
        icon: Wallet,
        text: lang === "pt"
          ? `Avaliar liberação da caução (${fmtMoney(r.caucaoValor, r.moeda)})`
          : `Beoordeel vrijgave borg (${fmtMoney(r.caucaoValor, r.moeda)})`,
        tone: "muted",
      });
    }
  }
  if (r.status === "devolvido") {
    nextSteps.push({
      icon: CheckCircle2,
      text: lang === "pt" ? "Locação encerrada — nenhum próximo passo pendente" : "Verhuur afgesloten — geen openstaande stappen",
      tone: "muted",
    });
  }

  return (
    <div>
      <PageHeader
        title={`${v?.modelo ?? "—"}`}
        description={`${v?.placa ?? "—"} · ${c?.nome ?? "—"} · #${r.id.slice(0, 6)}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {r.status === "entregue" && (
              <Button size="sm" onClick={openRenew}>
                <Calendar className="h-4 w-4 mr-1" /> {t("renewRental")}
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => nav({ to: "/locacoes" })}>
              <ArrowLeft className="h-4 w-4 mr-1" /> {t("back")}
            </Button>
          </div>
        }
      />

      {/* Status hero + progresso */}
      <Card
        className={`p-5 mb-4 ${
          atrasado
            ? "bg-foreground text-background border-foreground"
            : r.status === "entregue"
              ? "bg-primary text-primary-foreground border-primary"
              : ""
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className={`text-[11px] uppercase tracking-widest ${atrasado || r.status === "entregue" ? "opacity-70" : "text-muted-foreground"}`}>
              {t("status")}
            </div>
            <div className="text-3xl font-semibold tracking-tight mt-1">{statusLabel}</div>
            <div className={`text-xs mt-1 ${atrasado || r.status === "entregue" ? "opacity-70" : "text-muted-foreground"}`}>
              {r.status === "pendente" && (lang === "pt" ? "Aguardando retirada do veículo" : "Wachten op afhaling")}
              {r.status === "entregue" && (indeterminado
                ? lang === "pt" ? "Prazo indeterminado — sem data de atraso" : "Onbepaalde termijn — geen te-laat-datum"
                : atrasado
                ? lang === "pt" ? `Devolução atrasada em ${Math.abs(diasRestantes)} dias` : `Retour ${Math.abs(diasRestantes)}d te laat`
                : diasRestantes === 0
                  ? lang === "pt" ? "Devolução hoje" : "Retour vandaag"
                  : lang === "pt" ? `${diasRestantes} dias restantes` : `${diasRestantes}d resterend`)}
              {r.status === "devolvido" && (lang === "pt" ? "Ciclo concluído" : "Cyclus voltooid")}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4 md:gap-8">
            <Metric label={lang === "pt" ? "Retirada" : "Ophalen"} value={r.dataRetirada} muted={atrasado || r.status === "entregue"} />
            <Metric
              label={lang === "pt" ? "Devolução" : "Retour"}
              value={indeterminado ? t("indefiniteTerm") : r.dataSaida}
              muted={atrasado || r.status === "entregue"}
            />
            <Metric label={lang === "pt" ? "Duração" : "Duur"} value={`${duracao}d`} muted={atrasado || r.status === "entregue"} />
          </div>
        </div>

        {/* Barra de progresso do período */}
        {r.status !== "pendente" && !indeterminado && (
          <div className="mt-5">
            <div className={`h-1.5 rounded-full overflow-hidden ${atrasado || r.status === "entregue" ? "bg-background/15" : "bg-muted"}`}>
              <div
                className={`h-full ${atrasado ? "bg-destructive" : "bg-background"}`}
                style={{ width: `${progresso}%` }}
              />
            </div>
            <div className={`mt-2 flex justify-between text-[10px] uppercase tracking-wider ${atrasado || r.status === "entregue" ? "opacity-60" : "text-muted-foreground"}`}>
              <span>{r.dataRetirada}</span>
              <span>{progresso.toFixed(0)}%</span>
              <span>{r.dataSaida}</span>
            </div>
          </div>
        )}
      </Card>

      {/* Grid principal */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4">
        {/* Valores */}
        <Card className="p-5 lg:col-span-2">
          <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-4">
            {lang === "pt" ? "Valores" : "Bedragen"}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <ValueBlock label={t("price")} value={fmtMoney(r.valorAluguel, r.moeda)} highlight />
            <ValueBlock
              label={t("insurance")}
              value={r.seguroValor ? fmtMoney(r.seguroValor, r.moeda) : "—"}
            />
            <ValueBlock
              label={t("deposit")}
              value={r.caucaoValor ? fmtMoney(r.caucaoValor, r.moeda) : "—"}
              sub={r.caucaoStatus === "devolvido" ? (lang === "pt" ? "devolvida" : "vrijgegeven") : r.caucaoValor ? (lang === "pt" ? "retida" : "aangehouden") : undefined}
            />
            <ValueBlock
              label={lang === "pt" ? "Total cliente" : "Totaal klant"}
              value={fmtMoney(totalCliente, r.moeda)}
              sub={lang === "pt" ? `${duracao} dias · ${r.moeda}` : `${duracao}d · ${r.moeda}`}
            />
          </div>
          <div className="mt-4">
            <Badge variant={r.pagamentoStatus === "pago" ? "secondary" : "outline"}>
              {t("paymentStatus")}: {r.pagamentoStatus === "pago" ? t("paymentPaid") : t("paymentOpen")}
            </Badge>
          </div>

          {(r.renovacoes?.length ?? 0) > 0 && (
            <div className="mt-6">
              <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
                {t("renewals")}
              </div>
              <ul className="divide-y divide-border rounded-md border border-border">
                {r.renovacoes!.map((item, i) => (
                  <li key={`${item.quando}-${i}`} className="px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span>
                        {item.prazoIndeterminado
                          ? t("indefiniteTerm")
                          : `${lang === "pt" ? "Até" : "Tot"} ${item.dataSaidaNova}`}
                      </span>
                      {item.valor != null && item.moeda ? (
                        <span className="font-mono tabular-nums">{fmtMoney(item.valor, item.moeda)}</span>
                      ) : null}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {item.quando}
                      {item.usuario ? ` · ${item.usuario}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {relatedFinance.length > 0 && (
            <div className="mt-6">
              <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
                {lang === "pt" ? "Movimentos financeiros" : "Financiële mutaties"}
              </div>
              <ul className="divide-y divide-border rounded-md border border-border">
                {relatedFinance.slice(0, 6).map((f) => (
                  <li key={f.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate">{f.descricao}</div>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{f.data}</div>
                    </div>
                    <span className={`font-mono tabular-nums text-sm ${f.tipo === "entrada" ? "text-foreground" : "text-muted-foreground"}`}>
                      {f.tipo === "entrada" ? "+" : "−"} {fmtMoney(f.valor, f.moeda)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Próximos passos */}
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-4">
            {lang === "pt" ? "Próximos passos" : "Volgende stappen"}
          </div>
          <ul className="space-y-3">
            {nextSteps.map((step, i) => {
              const Icon = step.icon;
              return (
                <li key={i} className="flex gap-3">
                  <div
                    className={`h-8 w-8 rounded-md grid place-items-center shrink-0 ${
                      step.tone === "warn"
                        ? "bg-foreground text-background"
                        : step.tone === "primary"
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm">{step.text}</div>
                    {step.action && step.cta && (
                      <Button size="sm" className="mt-2" onClick={step.action}>
                        {step.cta}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-5 pt-4 border-t border-border space-y-2">
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                void generateContractPDF(r, v, c, lang)
                  .then(() => {
                    logAction("admin1", `Gerou contrato PDF ${r.id.slice(0, 6)}`);
                    toast.success("PDF");
                  })
                  .catch((error) => {
                    toast.error(error instanceof Error ? error.message : "Não foi possível gerar o PDF");
                  });
              }}
            >
              <FileDown className="h-4 w-4 mr-2" /> {t("contract")} (PDF)
            </Button>
            {rentalCoupons.map((coupon) => (
              <Button
                key={coupon.id}
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => downloadCoupon(coupon)}
              >
                <Receipt className="h-4 w-4 mr-2" /> {coupon.codigo}
              </Button>
            ))}
            <Button variant="outline" size="sm" className="w-full justify-start" asChild>
              <Link to="/veiculos/$id" params={{ id: r.veiculoId }}>
                <Car className="h-4 w-4 mr-2" /> {lang === "pt" ? "Ver veículo" : "Voertuig"}
              </Link>
            </Button>
            <Button variant="outline" size="sm" className="w-full justify-start" asChild>
              <Link to="/clientes/$id" params={{ id: r.clienteId }}>
                <User className="h-4 w-4 mr-2" /> {lang === "pt" ? "Ver cliente" : "Klant"}
              </Link>
            </Button>
          </div>
        </Card>
      </div>

      {/* Histórico + partes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4">
        <Card className="p-5 lg:col-span-2">
          <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-4">
            {lang === "pt" ? "Histórico" : "Geschiedenis"}
          </div>
          <ol className="relative border-l border-border ml-2">
            <TimelineItem
              icon={Calendar}
              title={lang === "pt" ? "Locação criada" : "Verhuur aangemaakt"}
              date={r.dataRetirada}
              detail={`${v?.modelo} · ${c?.nome}`}
            />
            {r.contratoAssinaturaUrl && (
              <TimelineItem
                icon={FileDown}
                title={t("contractSigned")}
                date={r.contratoAssinadoEm ?? r.dataRetirada}
              />
            )}
            {r.vistoriaRetirada && (
              <TimelineItem
                icon={ShieldCheck}
                title={t("inspectionOut")}
                date={r.dataRetirada}
                detail={[
                  r.vistoriaRetirada.km != null ? `${r.vistoriaRetirada.km.toLocaleString("pt-BR")} km` : null,
                  r.vistoriaRetirada.tanque && t("checklistTank"),
                  r.vistoriaRetirada.limpo && t("checklistClean"),
                  r.vistoriaRetirada.semAvarias && t("checklistDamage"),
                ].filter(Boolean).join(" · ")}
              />
            )}
            {r.status !== "pendente" && (
              <TimelineItem icon={CheckCircle2} title={t("delivered")} date={r.dataRetirada} tone="primary" />
            )}
            {rentalCoupons.map((coupon) => (
              <TimelineItem
                key={coupon.id}
                icon={Receipt}
                title={`${t("couponIssued")} ${coupon.codigo}`}
                date={coupon.createdAt}
                detail={`${COUPON_KIND_LABELS[coupon.tipo][lang]} · ${fmtMoney(coupon.total, coupon.moeda)}`}
              />
            ))}
            {clientLogs.map((l) => (
              <TimelineItem key={l.id} icon={Clock} title={l.acao} date={l.quando} muted />
            ))}
            {r.vistoriaDevolucao && (
              <TimelineItem
                icon={ShieldCheck}
                title={t("inspectionIn")}
                date={r.dataSaida}
                detail={[
                  r.vistoriaDevolucao.km != null
                    ? `${r.vistoriaDevolucao.km.toLocaleString("pt-BR")} km`
                    : null,
                  r.vistoriaDevolucao.obs || (lang === "pt" ? "Sem observações" : "Geen opmerkingen"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            )}
            {r.status === "devolvido" && (
              <TimelineItem icon={CheckCircle2} title={t("returned")} date={r.dataSaida} tone="primary" />
            )}
          </ol>

          {(r.contratoAssinaturaUrl ||
            r.vistoriaRetirada?.kmFotoUrl ||
            (r.vistoriaRetirada?.fotos?.length ?? 0) > 0 ||
            r.vistoriaDevolucao?.kmFotoUrl ||
            (r.vistoriaDevolucao?.fotos?.length ?? 0) > 0) && (
            <div className="mt-6 space-y-5">
              {r.contratoAssinaturaUrl && r.status !== "pendente" && (
                <div>
                  <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
                    {t("contractSigned")}
                  </div>
                  <img
                    src={r.contratoAssinaturaUrl}
                    alt=""
                    className="w-full max-w-md max-h-36 object-contain rounded-md border border-border bg-white"
                  />
                </div>
              )}
              {r.vistoriaRetirada && (
                <InspectionPhotoGallery
                  title={t("inspectionOut")}
                  kmFotoUrl={r.vistoriaRetirada.kmFotoUrl}
                  fotos={r.vistoriaRetirada.fotos}
                  kmLabel={lang === "pt" ? "Odômetro" : "Teller"}
                />
              )}
              {r.vistoriaDevolucao && (
                <InspectionPhotoGallery
                  title={t("inspectionIn")}
                  kmFotoUrl={r.vistoriaDevolucao.kmFotoUrl}
                  fotos={r.vistoriaDevolucao.fotos}
                  kmLabel={lang === "pt" ? "Odômetro" : "Teller"}
                />
              )}
            </div>
          )}

          {vehicleMaint.length > 0 && (
            <div className="mt-6">
              <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">
                {lang === "pt" ? "Manutenções recentes do veículo" : "Recent onderhoud voertuig"}
              </div>
              <ul className="divide-y divide-border rounded-md border border-border">
                {vehicleMaint.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <Wrench className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="truncate">{m.pecas}</div>
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {m.data} ·{" "}
                        {m.tipo === "preventiva"
                          ? t("preventive")
                          : m.tipo === "troca_oleo"
                            ? lang === "pt"
                              ? "Troca de óleo"
                              : "Olieverversing"
                            : t("corrective")}
                        {m.tipo === "troca_oleo" && m.kmTroca != null
                          ? ` · ${m.kmTroca.toLocaleString("pt-BR")} km`
                          : ""}
                      </div>
                    </div>
                    <span className="font-mono tabular-nums text-xs">{fmtMoney(m.custo, m.moeda)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* Partes */}
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-4">
            {lang === "pt" ? "Partes" : "Partijen"}
          </div>
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="h-7 w-7 rounded-md bg-muted grid place-items-center">
                  <Car className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="text-xs uppercase tracking-wider text-muted-foreground">{t("vehicles")}</div>
              </div>
              <div className="text-sm font-medium">{v?.modelo}</div>
              <div className="text-xs text-muted-foreground font-mono">{v?.placa}</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge variant="outline" className="rounded-sm text-[10px]">{v?.categoria}</Badge>
                {v?.ano && <Badge variant="outline" className="rounded-sm text-[10px]">{v.ano}</Badge>}
                <Badge variant="outline" className="rounded-sm text-[10px]">
                  {otherRentals} {lang === "pt" ? "outras locações" : "andere huren"}
                </Badge>
              </div>
            </div>
            <div className="border-t border-border pt-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="h-7 w-7 rounded-md bg-muted grid place-items-center">
                  <User className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="text-xs uppercase tracking-wider text-muted-foreground">{t("clients")}</div>
              </div>
              <div className="text-sm font-medium">{c?.nome}</div>
              <div className="text-xs text-muted-foreground">{c?.whatsapp}</div>
              {c?.email && <div className="text-xs text-muted-foreground truncate">{c.email}</div>}
              {c?.suriname && (
                <Badge variant="outline" className="rounded-sm text-[10px] mt-2">
                  {t("suriname")}
                </Badge>
              )}
            </div>
          </div>
        </Card>
      </div>

      {r.status === "pendente" && (
        <Card className="p-5 mb-4">
          <div className="mb-4">
            <div className="text-[11px] uppercase tracking-widest text-muted-foreground">
              {t("inspectionOut")}
            </div>
            <div className="text-sm text-muted-foreground mt-0.5">
              {lang === "pt"
                ? "Checklist, km, foto do odômetro e fotos do carro antes de entregar"
                : "Checklist, km, tellerfoto en foto's van de auto vóór aflevering"}
            </div>
            {v?.kmAtual != null && (
              <p className="text-xs text-muted-foreground mt-2">
                {lang === "pt" ? "Km atual cadastrado" : "Huidige km"}:{" "}
                <span className="font-mono font-medium text-foreground">
                  {v.kmAtual.toLocaleString("pt-BR")}
                </span>
              </p>
            )}
          </div>
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ChecklistItem
                label={t("checklistTank")}
                checked={outInsp.tanque}
                onChange={(val) => setOutInsp({ ...outInsp, tanque: val })}
              />
              <ChecklistItem
                label={t("checklistClean")}
                checked={outInsp.limpo}
                onChange={(val) => setOutInsp({ ...outInsp, limpo: val })}
              />
              <ChecklistItem
                label={t("checklistDamage")}
                checked={outInsp.semAvarias}
                onChange={(val) => setOutInsp({ ...outInsp, semAvarias: val })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{lang === "pt" ? "Quilometragem (odômetro)" : "Kilometerstand"}</Label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={outInsp.km}
                  onChange={(e) =>
                    setOutInsp({
                      ...outInsp,
                      km: e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                  required
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t("observation")}</Label>
                <Textarea
                  rows={2}
                  value={outInsp.obs}
                  onChange={(e) => setOutInsp({ ...outInsp, obs: e.target.value })}
                />
              </div>
            </div>
            <OdometerPhotoField
              label={lang === "pt" ? "Foto do odômetro" : "Foto kilometerteller"}
              photo={outPhoto}
              onChange={setOutPhoto}
            />
            <InspectionPhotosField
              label={t("vehiclePhotos")}
              hint={
                lang === "pt"
                  ? "Frente, laterais, traseira e interior · até 8 fotos"
                  : "Voor, zijkanten, achter en interieur · max. 8 foto's"
              }
              photos={outCarPhotos}
              onChange={setOutCarPhotos}
            />
            <div className="rounded-md border border-border p-4 space-y-3">
              <div>
                <div className="text-[11px] uppercase tracking-widest text-muted-foreground">
                  {t("contract")}
                </div>
                <p className="text-sm mt-1">
                  {lang === "pt"
                    ? "Benjamin Transport N.V. · vire o iPad para o cliente assinar"
                    : "Benjamin Transport N.V. · draai de iPad naar de klant"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {c?.nome ?? "—"} · {v?.modelo ?? "—"} {v?.placa ?? ""} · {fmtMoney(r.valorAluguel, r.moeda)}
                </p>
              </div>
              {r.contratoAssinaturaUrl ? (
                <div className="space-y-2">
                  <img
                    src={r.contratoAssinaturaUrl}
                    alt=""
                    className="w-full max-h-40 object-contain rounded-md border border-border bg-white"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("contractSigned")}
                    {r.contratoAssinadoEm ? ` · ${r.contratoAssinadoEm}` : ""}
                  </p>
                </div>
              ) : (
                <SignaturePad
                  hint={t("signHere")}
                  clearLabel={t("clearSignature")}
                  confirmLabel={t("confirmSignature")}
                  confirming={signing}
                  onEmpty={() =>
                    toast.error(
                      lang === "pt" ? "Peça ao cliente para assinar na caixa." : "Laat de klant in het vak tekenen.",
                    )
                  }
                  onConfirm={(dataUrl) => void saveSignature(dataUrl)}
                />
              )}
            </div>
            {r.pagamentoStatus !== "pago" && (
              <div className="rounded-md border border-border p-4 space-y-3">
                <div className="text-[11px] uppercase tracking-widest text-muted-foreground">
                  {t("paymentStatus")}
                </div>
                <p className="text-sm">{t("choosePaymentMoment")}</p>
                <RadioGroup
                  value={payAtPickup || undefined}
                  onValueChange={(v) => setPayAtPickup(v as "agora" | "depois")}
                  className="gap-3"
                >
                  <label className="flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer has-[[data-state=checked]]:border-primary">
                    <RadioGroupItem value="agora" className="mt-0.5" />
                    <span>
                      <span className="block text-sm font-medium">{t("payNowAtPickup")}</span>
                      <span className="block text-xs text-muted-foreground">
                        {fmtMoney(r.valorAluguel + (r.seguroValor ?? 0), r.moeda)}
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer has-[[data-state=checked]]:border-primary">
                    <RadioGroupItem value="depois" className="mt-0.5" />
                    <span className="text-sm font-medium">{t("payLaterAtReturn")}</span>
                  </label>
                </RadioGroup>
              </div>
            )}
            <div className="flex flex-col items-end gap-2">
              {!r.contratoAssinaturaUrl && (
                <p className="text-xs text-muted-foreground">{t("signatureRequired")}</p>
              )}
              <Button onClick={markDelivered} disabled={busy || !r.contratoAssinaturaUrl}>
                {busy
                  ? lang === "pt"
                    ? "Salvando..."
                    : "Opslaan..."
                  : lang === "pt"
                    ? "Entregar veículo"
                    : "Voertuig afleveren"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {r.status === "entregue" && (
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-muted-foreground">
                {t("inspectionIn")}
              </div>
              <div className="text-sm text-muted-foreground mt-0.5">
                {lang === "pt"
                  ? "Checklist, km, foto do odômetro e fotos do carro na devolução"
                  : "Checklist, km, tellerfoto en foto's van de auto bij retour"}
              </div>
              {(r.vistoriaRetirada?.km != null || v?.kmAtual != null) && (
                <p className="text-xs text-muted-foreground mt-2">
                  {lang === "pt" ? "Km na retirada" : "Km bij uitgifte"}:{" "}
                  <span className="font-mono font-medium text-foreground">
                    {(r.vistoriaRetirada?.km ?? v?.kmAtual)?.toLocaleString("pt-BR")}
                  </span>
                </p>
              )}
            </div>
          </div>
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ChecklistItem
                label={t("checklistTank")}
                checked={insp.tanque}
                onChange={(val) => setInsp({ ...insp, tanque: val })}
              />
              <ChecklistItem
                label={t("checklistClean")}
                checked={insp.limpo}
                onChange={(val) => setInsp({ ...insp, limpo: val })}
              />
              <ChecklistItem
                label={t("checklistDamage")}
                checked={insp.semAvarias}
                onChange={(val) => setInsp({ ...insp, semAvarias: val })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{lang === "pt" ? "Quilometragem (odômetro)" : "Kilometerstand"}</Label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={insp.km}
                  onChange={(e) =>
                    setInsp({
                      ...insp,
                      km: e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("nonComplianceFee")}</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={insp.taxa}
                  onChange={(e) => setInsp({ ...insp, taxa: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("observation")}</Label>
                <Textarea
                  rows={2}
                  value={insp.obs}
                  onChange={(e) => setInsp({ ...insp, obs: e.target.value })}
                />
              </div>
            </div>
            <OdometerPhotoField
              label={lang === "pt" ? "Foto do odômetro" : "Foto kilometerteller"}
              photo={inPhoto}
              onChange={setInPhoto}
            />
            <InspectionPhotosField
              label={t("vehiclePhotos")}
              hint={
                lang === "pt"
                  ? "Frente, laterais, traseira e interior · até 8 fotos"
                  : "Voor, zijkanten, achter en interieur · max. 8 foto's"
              }
              photos={inCarPhotos}
              onChange={setInCarPhotos}
            />
            <div className="flex justify-end">
              <Button onClick={startReturnWizard} disabled={busy}>
                {busy
                  ? lang === "pt"
                    ? "Salvando..."
                    : "Opslaan..."
                  : lang === "pt"
                    ? "Fechar locação"
                    : "Verhuur afsluiten"}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("renewRental")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {lang === "pt"
                ? "A cliente continua com o mesmo carro. Escolha um novo prazo ou deixe indeterminado."
                : "De klant houdt dezelfde auto. Kies een nieuwe termijn of laat die onbepaald."}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={renewIndefinite}
                onCheckedChange={(v) => setRenewIndefinite(Boolean(v))}
              />
              {t("indefiniteTerm")}
            </label>
            {!renewIndefinite && (
              <div className="space-y-1.5">
                <Label>{t("newReturnDate")}</Label>
                <Input
                  type="date"
                  value={renewDate}
                  min={r.dataRetirada}
                  onChange={(e) => setRenewDate(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>{t("renewalValue")}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={renewValor}
                onChange={(e) =>
                  setRenewValor(e.target.value === "" ? "" : Number(e.target.value))
                }
                placeholder={fmtMoney(r.valorAluguel, r.moeda)}
              />
              <p className="text-[11px] text-muted-foreground">
                {lang === "pt"
                  ? "Vazio = mantém o valor atual. Se preencher, lança no financeiro em dólar."
                  : "Leeg = huidig bedrag. Invullen = boeking in dollar."}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenewOpen(false)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void saveRenewal()} disabled={renewing}>
              {renewing ? "…" : t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={returnStep === "date"} onOpenChange={(open) => !open && setReturnStep(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("returnDateCorrect")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("plannedReturnDate")}: <span className="font-medium text-foreground">{r.dataSaida}</span>
          </p>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              variant="outline"
              onClick={() => {
                setDateCorrect(false);
                setAdjustedAluguel(suggestedAluguel);
                setReturnStep("adjust");
              }}
            >
              {t("no")}
            </Button>
            <Button
              onClick={() => {
                setDateCorrect(true);
                setReturnStep("pay");
              }}
            >
              {t("yes")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={returnStep === "adjust"} onOpenChange={(open) => !open && setReturnStep(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("realReturnDate")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("plannedReturnDate")}: {r.dataSaida}
            </p>
            <div className="space-y-1.5">
              <Label>{t("realReturnDate")}</Label>
              <Input
                type="date"
                value={realReturnDate}
                min={r.dataRetirada}
                onChange={(e) => {
                  setRealReturnDate(e.target.value);
                  setAdjustedAluguel(
                    rentalTotalFromDaily(daily, r.dataRetirada, e.target.value || r.dataRetirada),
                  );
                }}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              {t("dailyRate")}: {fmtMoney(daily, r.moeda)} · {t("billableDays")}: {adjustedDays}
            </p>
            <div className="space-y-1.5">
              <Label>{t("adjustedRentalValue")}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={adjustedAluguel}
                onChange={(e) =>
                  setAdjustedAluguel(e.target.value === "" ? "" : Number(e.target.value))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturnStep("date")}>
              {t("back")}
            </Button>
            <Button onClick={() => setReturnStep("pay")}>{t("continue")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={returnStep === "pay"} onOpenChange={(open) => !open && setReturnStep(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dueNow.total > 0 ? t("amountDueNow") : t("confirmReceipt")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            {dueNow.total === 0 ? (
              <p className="text-muted-foreground">{t("alreadyPaidNoExtra")}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {dueNow.aluguel > 0 && (
                  <li className="flex justify-between px-3 py-2">
                    <span>
                      {r.pagamentoStatus === "pago" ? t("extraRentalCharge") : t("rentalCharge")}
                    </span>
                    <span className="font-medium">{fmtMoney(dueNow.aluguel, r.moeda)}</span>
                  </li>
                )}
                {dueNow.seguro > 0 && (
                  <li className="flex justify-between px-3 py-2">
                    <span>{t("insuranceCharge")}</span>
                    <span className="font-medium">{fmtMoney(dueNow.seguro, r.moeda)}</span>
                  </li>
                )}
                {dueNow.taxa > 0 && (
                  <li className="flex justify-between px-3 py-2">
                    <span>{t("nonComplianceFee")}</span>
                    <span className="font-medium">{fmtMoney(dueNow.taxa, r.moeda)}</span>
                  </li>
                )}
                <li className="flex justify-between px-3 py-2 font-medium">
                  <span>{t("amountDueNow")}</span>
                  <span>{fmtMoney(dueNow.total, r.moeda)}</span>
                </li>
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setReturnStep(dateCorrect ? "date" : "adjust")}
            >
              {t("back")}
            </Button>
            <Button onClick={() => void submitReturn(dateCorrect)} disabled={busy}>
              {busy ? "…" : dueNow.total > 0 ? t("confirmPayment") : t("confirmReceipt")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const MAX_INSPECTION_PHOTOS = 8;

function InspectionPhotosField({
  label,
  hint,
  photos,
  onChange,
}: {
  label: string;
  hint: string;
  photos: { file: File; preview: string }[];
  onChange: (next: { file: File; preview: string }[]) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {photos.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {photos.map((photo, i) => (
            <div key={photo.preview} className="relative">
              <img
                src={photo.preview}
                alt=""
                className="aspect-video w-full object-cover rounded-md border border-border"
              />
              <button
                type="button"
                className="absolute top-1 right-1 h-6 w-6 rounded-full bg-foreground text-background grid place-items-center"
                onClick={() => {
                  URL.revokeObjectURL(photo.preview);
                  onChange(photos.filter((_, idx) => idx !== i));
                }}
                aria-label="Remover foto"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {photos.length < MAX_INSPECTION_PHOTOS && (
        <label className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border p-4 cursor-pointer hover:bg-muted/40">
          <Upload className="h-4 w-4 text-muted-foreground" />
          <span className="text-xs text-muted-foreground text-center">{hint}</span>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith("image/"));
              e.target.value = "";
              const room = MAX_INSPECTION_PHOTOS - photos.length;
              const added = files.slice(0, room).map((file) => ({
                file,
                preview: URL.createObjectURL(file),
              }));
              if (added.length) onChange([...photos, ...added]);
            }}
          />
        </label>
      )}
    </div>
  );
}

function InspectionPhotoGallery({
  title,
  kmFotoUrl,
  fotos,
  kmLabel,
}: {
  title: string;
  kmFotoUrl?: string;
  fotos?: string[];
  kmLabel: string;
}) {
  const carFotos = fotos ?? [];
  if (!kmFotoUrl && carFotos.length === 0) return null;
  return (
    <div>
      <div className="text-[11px] uppercase tracking-widest text-muted-foreground mb-2">{title}</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {kmFotoUrl && (
          <a href={kmFotoUrl} target="_blank" rel="noreferrer" className="block">
            <img
              src={kmFotoUrl}
              alt={kmLabel}
              className="aspect-video w-full object-cover rounded-md border border-border"
            />
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mt-1">{kmLabel}</div>
          </a>
        )}
        {carFotos.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" className="block">
            <img
              src={url}
              alt=""
              className="aspect-video w-full object-cover rounded-md border border-border"
            />
          </a>
        ))}
      </div>
    </div>
  );
}

function OdometerPhotoField({
  label,
  photo,
  onChange,
}: {
  label: string;
  photo: { file: File; preview: string } | null;
  onChange: (next: { file: File; preview: string } | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {photo ? (
        <div className="relative w-full max-w-xs">
          <img
            src={photo.preview}
            alt=""
            className="aspect-video w-full object-cover rounded-md border border-border"
          />
          <button
            type="button"
            className="absolute top-1 right-1 h-6 w-6 rounded-full bg-foreground text-background grid place-items-center"
            onClick={() => {
              URL.revokeObjectURL(photo.preview);
              onChange(null);
            }}
            aria-label="Remover foto"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <label className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border p-4 cursor-pointer hover:bg-muted/40 max-w-xs">
          <Upload className="h-4 w-4 text-muted-foreground" />
          <span className="text-xs text-muted-foreground text-center">
            PNG, JPG ou WEBP · foto do painel
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file || !file.type.startsWith("image/")) return;
              onChange({ file, preview: URL.createObjectURL(file) });
            }}
          />
        </label>
      )}
    </div>
  );
}

function Metric({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div>
      <div className={`text-[10px] uppercase tracking-widest ${muted ? "opacity-60" : "text-muted-foreground"}`}>{label}</div>
      <div className="text-sm font-medium tabular-nums mt-1">{value}</div>
    </div>
  );
}

function ValueBlock({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className={`rounded-md p-3 border ${highlight ? "bg-primary text-primary-foreground border-primary" : "bg-muted/40 border-border"}`}>
      <div className={`text-[10px] uppercase tracking-widest ${highlight ? "opacity-70" : "text-muted-foreground"}`}>{label}</div>
      <div className="text-lg font-semibold tracking-tight mt-1 tabular-nums">{value}</div>
      {sub && <div className={`text-[10px] mt-1 ${highlight ? "opacity-70" : "text-muted-foreground"}`}>{sub}</div>}
    </div>
  );
}

function ChecklistItem({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label
      className={`flex items-center gap-2 text-sm border rounded-md px-3 py-2 cursor-pointer transition ${
        checked ? "border-foreground bg-foreground/5" : "border-border"
      }`}
    >
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(Boolean(v))} />
      {label}
    </label>
  );
}

function TimelineItem({
  icon: Icon,
  title,
  date,
  detail,
  tone,
  muted,
}: {
  icon: typeof Calendar;
  title: string;
  date: string;
  detail?: string;
  tone?: "primary";
  muted?: boolean;
}) {
  return (
    <li className="mb-4 ml-4 last:mb-0">
      <span
        className={`absolute -left-[9px] flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-background ${
          tone === "primary" ? "bg-primary" : muted ? "bg-muted-foreground/40" : "bg-foreground"
        }`}
      >
        <Icon className="h-2.5 w-2.5 text-background" />
      </span>
      <div className="text-sm">{title}</div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">{date}</div>
      {detail && <div className="text-xs text-muted-foreground mt-1">{detail}</div>}
    </li>
  );
}
