import {
  canManageUsers,
  canViewFinance,
  rentalTotalFromDaily,
  type Client,
  type FinanceEntry,
  type InspectionIn,
  type InspectionOut,
  type Maintenance,
  type Rental,
  type TransferService,
  type Vehicle,
} from "@/domain/models";
import {
  authenticate,
  destroySession,
  hashPassword,
  readSession,
  requireSession,
} from "@/server/auth/auth.server";
import {
  deliverRental,
  signRentalContract,
  deleteFinanceEntry,
  findStore,
  insertActivityLog,
  insertClient,
  insertFinanceEntry,
  insertMaintenance,
  insertRental,
  deleteTransferService,
  insertTransferService,
  updateTransferService,
  insertVehicle,
  registerOilChange,
  renewRental,
  returnRental,
  assertVehicleCategoryExists,
  deleteVehicleCategory,
  insertVehicleCategory,
  setVehicleHidden,
  updateClient,
  updateUserPassword,
  updateVehicle,
  updateVehicleCategory,
  type VehicleUpdateInput,
} from "@/server/repositories/store.repository.server";

export async function loginHandler(data: { login: string; password: string }) {
  const user = await authenticate(data.login, data.password);
  if (!user) throw new Error("Senha ou login não compatível");
  // Não bloqueia a resposta do login pela auditoria (1 RTT remoto a menos).
  void insertActivityLog({
    usuario: user.login,
    acao: `Login efetuado (${user.nome})`,
    categoria: "auth",
  }).catch((error) => {
    console.error("Falha ao registrar login", error);
  });
  return user;
}

export async function logoutHandler() {
  const session = await requireSession();
  await insertActivityLog({
    usuario: session.login,
    acao: `Logout (${session.nome})`,
    categoria: "auth",
  });
  await destroySession();
  return { ok: true };
}

export async function currentUserHandler() {
  const session = await readSession();
  if (!session) return null;
  return {
    id: session.userId,
    login: session.login,
    nome: session.nome,
    email: session.email,
  };
}

export async function storeHandler() {
  const session = await requireSession();
  const store = await findStore();
  if (canViewFinance(session.login)) return store;
  return { ...store, finance: [] };
}

function requireFinanceAccess(login: string) {
  if (!canViewFinance(login)) {
    throw new Error("Sem permissão para o financeiro");
  }
}

export async function createVehicleHandler(data: Omit<Vehicle, "id">) {
  const session = await requireSession();
  const categoria = await assertVehicleCategoryExists(data.categoria);
  const id = await insertVehicle({ ...data, categoria, oculto: false });
  await insertActivityLog({
    usuario: session.login,
    acao: `Cadastrou veículo ${data.modelo} (${data.placa})`,
    categoria: "veiculo",
    detalhes: { id, fotos: data.fotos.length },
  });
  return { id };
}

export async function updateVehicleHandler(data: { id: string } & VehicleUpdateInput) {
  const session = await requireSession();
  const { id, ...input } = data;
  const categoria = await assertVehicleCategoryExists(input.categoria);
  await updateVehicle(id, { ...input, categoria });
  await insertActivityLog({
    usuario: session.login,
    acao: `Atualizou veículo ${input.modelo} (${input.placa})`,
    categoria: "veiculo",
    detalhes: { id },
  });
  return { id };
}

export async function hideVehicleHandler(data: { id: string }) {
  const session = await requireSession();
  const vehicle = await setVehicleHidden(data.id, true);
  await insertActivityLog({
    usuario: session.login,
    acao: `Ocultou veículo ${vehicle.modelo} (${vehicle.placa}) — histórico preservado`,
    categoria: "veiculo",
    detalhes: { id: data.id, oculto: true },
  });
  return { id: data.id };
}

export async function restoreVehicleHandler(data: { id: string }) {
  const session = await requireSession();
  const vehicle = await setVehicleHidden(data.id, false);
  await insertActivityLog({
    usuario: session.login,
    acao: `Restaurou veículo ${vehicle.modelo} (${vehicle.placa}) na lista`,
    categoria: "veiculo",
    detalhes: { id: data.id, oculto: false },
  });
  return { id: data.id };
}

export async function createVehicleCategoryHandler(data: { nome: string }) {
  const session = await requireSession();
  const category = await insertVehicleCategory(data.nome);
  await insertActivityLog({
    usuario: session.login,
    acao: `Cadastrou categoria de veículo ${category.nome}`,
    categoria: "veiculo",
    detalhes: { id: category.id, nome: category.nome },
  });
  return category;
}

export async function updateVehicleCategoryHandler(data: { id: string; nome: string }) {
  const session = await requireSession();
  const category = await updateVehicleCategory(data.id, data.nome);
  await insertActivityLog({
    usuario: session.login,
    acao: `Atualizou categoria de veículo para ${category.nome}`,
    categoria: "veiculo",
    detalhes: { id: category.id, nome: category.nome },
  });
  return category;
}

export async function deleteVehicleCategoryHandler(data: {
  id: string;
  migrateToCategoryId?: string;
}) {
  const session = await requireSession();
  const result = await deleteVehicleCategory(data.id, data.migrateToCategoryId);
  await insertActivityLog({
    usuario: session.login,
    acao: result.vehiclesMoved
      ? `Excluiu categoria ${result.nome} e migrou ${result.vehiclesMoved} veículo(s) para ${result.migratedTo}`
      : `Excluiu categoria ${result.nome}`,
    categoria: "veiculo",
    detalhes: {
      id: result.id,
      nome: result.nome,
      migratedTo: result.migratedTo,
      vehiclesMoved: result.vehiclesMoved,
    },
  });
  return result;
}

export async function uploadVehiclePhotosHandler(data: { images: string[] }) {
  const session = await requireSession();
  const { saveVehiclePhotoDataUrls } = await import("@/server/uploads/storage.server");
  const urls = await saveVehiclePhotoDataUrls(data.images);
  await insertActivityLog({
    usuario: session.login,
    acao: `Enviou ${urls.length} foto(s) de veículo`,
    categoria: "veiculo",
    detalhes: { count: urls.length },
  });
  return { urls };
}

export async function createClientHandler(data: Omit<Client, "id" | "updatedAt">) {
  const session = await requireSession();
  const id = await insertClient(data);
  await insertActivityLog({
    usuario: session.login,
    acao: `Cadastrou cliente ${data.nome}`,
    categoria: "cliente",
    detalhes: { id },
  });
  return { id };
}

export async function updateClientHandler(
  data: { id: string } & Omit<Client, "id" | "updatedAt">,
) {
  const session = await requireSession();
  const { id, ...input } = data;
  await updateClient(id, input);
  await insertActivityLog({
    usuario: session.login,
    acao: `Atualizou cliente ${input.nome}`,
    categoria: "cliente",
    detalhes: { id },
  });
  return { id };
}

export async function createRentalHandler(
  data: Omit<Rental, "id" | "status" | "valorAluguel" | "prazoIndeterminado" | "renovacoes"> & {
    valorDiaria: number;
  },
) {
  const session = await requireSession();
  if (data.dataSaida < data.dataRetirada) {
    throw new Error("A devolução não pode ser antes da retirada");
  }
  const { valorDiaria, ...rest } = data;
  const valorAluguel = rentalTotalFromDaily(valorDiaria, data.dataRetirada, data.dataSaida);
  const id = await insertRental({ ...rest, valorAluguel, valorDiaria });
  await insertActivityLog({
    usuario: session.login,
    acao: `Registrou locação ${id.slice(0, 6)} (${data.dataRetirada} → ${data.dataSaida})`,
    categoria: "locacao",
    detalhes: { id, valorDiaria, valorAluguel },
  });
  return { id };
}

export async function createMaintenanceHandler(data: Omit<Maintenance, "id">) {
  const session = await requireSession();
  const id = await insertMaintenance(data);
  await insertActivityLog({
    usuario: session.login,
    acao: `Registrou manutenção ${data.tipo}`,
    categoria: "manutencao",
    detalhes: { id, veiculoId: data.veiculoId },
  });
  return { id };
}

export async function registerOilChangeHandler(data: {
  veiculoId: string;
  kmTroca: number;
  custo: number;
  moeda: Maintenance["moeda"];
  data: string;
  obs?: string;
}) {
  const session = await requireSession();
  const id = await registerOilChange(data);
  await insertActivityLog({
    usuario: session.login,
    acao: `Registrou troca de óleo (km ${data.kmTroca})`,
    categoria: "manutencao",
    detalhes: { id, veiculoId: data.veiculoId, kmTroca: data.kmTroca },
  });
  return { id };
}

export async function signRentalContractHandler(data: { id: string; assinaturaUrl: string }) {
  const session = await requireSession();
  const result = await signRentalContract(data.id, data.assinaturaUrl);
  await insertActivityLog({
    usuario: session.login,
    acao: `Registrou assinatura do contrato ${data.id.slice(0, 6)}`,
    categoria: "locacao",
    detalhes: { id: data.id },
  });
  return result;
}

export async function deliverRentalHandler(data: {
  id: string;
  inspection: InspectionOut;
  pagarAgora: boolean;
}) {
  const session = await requireSession();
  const result = await deliverRental(data.id, data.inspection, session.login, data.pagarAgora);
  await insertActivityLog({
    usuario: session.login,
    acao: result.coupon
      ? `Marcou locação ${data.id.slice(0, 6)} como entregue (km ${data.inspection.km}) · ${
          data.pagarAgora ? "pago na retirada" : "pagamento na volta"
        } · cupom ${result.coupon.codigo}`
      : `Marcou locação ${data.id.slice(0, 6)} como entregue (km ${data.inspection.km}) · pagamento na volta`,
    categoria: "locacao",
    detalhes: {
      id: data.id,
      pagarAgora: data.pagarAgora,
      couponId: result.coupon?.id ?? null,
      codigo: result.coupon?.codigo ?? null,
    },
  });
  return { ok: true, coupon: result.coupon };
}

export async function renewRentalHandler(data: {
  id: string;
  prazoIndeterminado: boolean;
  dataSaida?: string;
  valor?: number;
}) {
  const session = await requireSession();
  const result = await renewRental({ ...data, usuario: session.login });
  await insertActivityLog({
    usuario: session.login,
    acao: result.coupon
      ? `Renovou locação ${data.id.slice(0, 6)} · cupom ${result.coupon.codigo}`
      : data.prazoIndeterminado
        ? `Renovou locação ${data.id.slice(0, 6)} com prazo indeterminado`
        : `Renovou locação ${data.id.slice(0, 6)} até ${data.dataSaida}`,
    categoria: "locacao",
    detalhes: {
      id: data.id,
      prazoIndeterminado: data.prazoIndeterminado,
      dataSaida: data.dataSaida ?? null,
      valor: data.valor ?? null,
      couponId: result.coupon?.id ?? null,
      codigo: result.coupon?.codigo ?? null,
    },
  });
  return result;
}

export async function returnRentalHandler(data: {
  id: string;
  inspection: InspectionIn;
  dataCorreta: boolean;
  dataSaidaReal?: string;
  valorAluguelAjustado?: number;
  confirmarPagamento: boolean;
}) {
  const session = await requireSession();
  const result = await returnRental(data.id, data.inspection, session.login, {
    dataCorreta: data.dataCorreta,
    dataSaidaReal: data.dataSaidaReal,
    valorAluguelAjustado: data.valorAluguelAjustado,
    confirmarPagamento: data.confirmarPagamento,
  });
  await insertActivityLog({
    usuario: session.login,
    acao: result.coupon
      ? `Fechou locação ${data.id.slice(0, 6)} · cupom ${result.coupon.codigo}`
      : `Fechou locação ${data.id.slice(0, 6)}`,
    categoria: "locacao",
    detalhes: result.coupon
      ? { id: data.id, couponId: result.coupon.id, codigo: result.coupon.codigo }
      : { id: data.id },
  });
  return { ok: true, coupon: result.coupon };
}

export async function createTransferServiceHandler(data: Omit<TransferService, "id">) {
  const session = await requireSession();
  const result = await insertTransferService(data, session.login);
  await insertActivityLog({
    usuario: session.login,
    acao: `Registrou Translato (${data.tipoServico}) para ${data.destino} · cupom ${result.coupon.codigo}`,
    categoria: "translato",
    detalhes: {
      id: result.id,
      veiculoId: data.veiculoId,
      valor: data.valor,
      moeda: data.moeda,
      couponId: result.coupon.id,
      codigo: result.coupon.codigo,
    },
  });
  return result;
}

export async function updateTransferServiceHandler(
  data: { id: string } & Omit<TransferService, "id">,
) {
  const session = await requireSession();
  requireFinanceAccess(session.login);
  const { id, ...input } = data;
  await updateTransferService(id, input);
  await insertActivityLog({
    usuario: session.login,
    acao: `Editou Translato ${id.slice(0, 6)} (${input.tipoServico}) para ${input.destino}`,
    categoria: "translato",
    detalhes: { id, veiculoId: input.veiculoId, valor: input.valor, moeda: input.moeda },
  });
  return { id };
}

export async function deleteTransferServiceHandler(data: { id: string }) {
  const session = await requireSession();
  requireFinanceAccess(session.login);
  await deleteTransferService(data.id);
  await insertActivityLog({
    usuario: session.login,
    acao: `Excluiu Translato ${data.id.slice(0, 6)}`,
    categoria: "translato",
    detalhes: { id: data.id },
  });
  return { id: data.id };
}

export async function createFinanceEntryHandler(
  data: Omit<FinanceEntry, "id" | "manual" | "valorUsd" | "taxaUsd" | "cotacaoEm" | "cotacaoFonte">,
) {
  const session = await requireSession();
  requireFinanceAccess(session.login);
  const result = await insertFinanceEntry({ ...data, manual: true });
  await insertActivityLog({
    usuario: session.login,
    acao: `Lançou ${data.tipo} manual: ${data.descricao}`,
    categoria: "financeiro",
    detalhes: {
      id: result.id,
      tipo: data.tipo,
      valor: data.valor,
      moeda: data.moeda,
      valorUsd: result.valorUsd,
      taxaUsd: result.taxaUsd,
    },
  });
  return result;
}

export async function updateUserPasswordHandler(data: { userId: string; password: string }) {
  const session = await requireSession();
  if (!canManageUsers(session.login)) {
    throw new Error("Sem permissão para alterar senhas");
  }
  const passwordHash = await hashPassword(data.password);
  const result = await updateUserPassword(data.userId, passwordHash, {
    actorUserId: session.userId,
    keepSessionId: session.sessionId,
  });
  await insertActivityLog({
    usuario: session.login,
    acao: `Alterou a senha de ${result.login}`,
    categoria: "usuario",
    detalhes: { id: result.id, login: result.login },
  });
  return { ok: true, login: result.login };
}

export async function deleteFinanceEntryHandler(data: { id: string }) {
  const session = await requireSession();
  requireFinanceAccess(session.login);
  await deleteFinanceEntry(data.id);
  await insertActivityLog({
    usuario: session.login,
    acao: `Excluiu lançamento financeiro manual ${data.id.slice(0, 6)}`,
    categoria: "financeiro",
    detalhes: { id: data.id },
  });
  return { id: data.id };
}

export async function activityLogHandler(data: {
  acao: string;
  categoria?: string;
  pagina?: string;
  detalhes?: Record<string, import("@/domain/models").JsonValue>;
}) {
  const session = await requireSession();
  await insertActivityLog({ usuario: session.login, ...data });
  return { ok: true };
}
