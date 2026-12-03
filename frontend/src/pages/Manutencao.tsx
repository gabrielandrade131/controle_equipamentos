import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { FormularioInspecaoManutencao } from "../components/FormularioInspecaoManutencao";
import { ModalEditarDetalhesManutencao } from "../components/ModalEditarDetalhesManutencao";
import { AlertModal } from "../components/AlertModal";
import { FilterPanel } from "../components/FilterPanel";
import { Pagination } from "../components/Pagination";
import {
  FotoRecebimentoManutencao,
  useManutencao,
} from "../hooks/useManutencao";
import { usePdfExportManutencao } from "../hooks/usePdfExportManutencao";
import { useFilters } from "../hooks/useFilters";
import { usePaginatedSelection } from "../hooks/usePaginatedSelection";
import { criarInspecaoVazia } from "../constants/inspecaoManutencao";
import { InspecaoManutencao } from "../types/manutencao";
import { FilterType } from "../types/filters";
import { formatDatePtBr, getLocalDateInput } from "../utils/date";
import { buildSelectOptions } from "../utils/filterOptions";
import { isOperationalUser, isDouglasUser } from "../utils/auth";
import {
  construirNomesArquivosSemana,
  filtrarManutencoesConcluidasNoPeriodo,
  obterIntervaloSemana,
} from "../utils/manutencaoSemanal";
import "./Manutencao.css";

const STATUS_LABELS: Record<string, string> = {
  EM_QUARENTENA: "Em quarentena",
  PENDENTE: "Pendente",
  EM_MANUTENCAO: "Em manutenção",
  OPERACIONAL: "Operacional",
  PARALISADA: "Paralisada",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

const TIPO_MANUTENCAO_LABELS: Record<string, string> = {
  CORRETIVA: "Corretiva",
  PREVENTIVA: "Preventiva",
};

const matchesTextFilter = (
  value: string | number | null | undefined,
  filter?: string,
) => {
  const normalizedFilter = String(filter ?? "")
    .trim()
    .toLowerCase();
  if (!normalizedFilter) return true;

  return String(value ?? "")
    .trim()
    .toLowerCase()
    .includes(normalizedFilter);
};

export const Manutencao: React.FC = () => {
  const location = useLocation();
  const [modo, setModo] = useState<
    | "lista"
    | "editar-formulario"
    | "editar-detalhes"
    | "editar-inspecao"
    | "criar-nova"
  >("lista");
  const [alertModal, setAlertModal] = useState<{
    isOpen: boolean;
    message: string;
  }>({ isOpen: false, message: "" });
  const isOperational = isOperationalUser();
  const [fotosRecebimento, setFotosRecebimento] = useState<
    FotoRecebimentoManutencao[]
  >([]);
  const [carregandoFotos, setCarregandoFotos] = useState(false);
  const [imagemAmpliada, setImagemAmpliada] = useState<{
    src: string;
    alt: string;
    legenda: string;
  } | null>(null);
  const [enviandoAnexoPdf, setEnviandoAnexoPdf] = useState(false);
  const [anexoEmOperacao, setAnexoEmOperacao] = useState<string | null>(null);
  const [statusEscolhido, setStatusEscolhido] = useState<string | null>(null);
  const [confirmandoStatus, setConfirmandoStatus] = useState(false);
  const [salvandoStatus, setSalvandoStatus] = useState(false);
  const [salvandoInspecao, setSalvandoInspecao] = useState(false);
  const [modalExportarAberto, setModalExportarAberto] = useState(false);
  const [dataInicioExportacao, setDataInicioExportacao] = useState(
    () => obterIntervaloSemana(getLocalDateInput()).inicio,
  );
  const [dataFimExportacao, setDataFimExportacao] = useState(
    () => obterIntervaloSemana(getLocalDateInput()).fim,
  );
  const [exportandoPeriodo, setExportandoPeriodo] = useState(false);
  const [progressoExportacaoPeriodo, setProgressoExportacaoPeriodo] =
    useState("");
  const {
    historico,
    adicionarInspecao,
    atualizarInspecao,
    atualizarInspecaoConcluida,
    buscarFotosRecebimento,
    anexarPdf,
    substituirAnexoPdf,
    removerAnexoPdf,
    carregarDetalhesManutencao,
    loading,
    error,
  } = useManutencao();
  const { exportInspecaoToPdf } = usePdfExportManutencao();
  const navigationFilters =
    (location.state as { filters?: FilterType } | null)?.filters ?? {};
  const { filters, updateFilters } = useFilters(
    "manutencao-filters",
    navigationFilters,
    false,
  );
  const numeroOrdemManutencaoOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.numeroOrdemManutencao)),
    [historico],
  );
  const tagOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.tag)),
    [historico],
  );
  const numeroSerieOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.numeroSerie)),
    [historico],
  );
  const tipoEquipamentoOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.tipoEquipamento)),
    [historico],
  );
  const fabricanteOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.fabricante)),
    [historico],
  );
  const responsavelOptions = useMemo(
    () => buildSelectOptions(historico.map((item) => item.responsavel)),
    [historico],
  );

  const intervaloExportacaoInvalido =
    Boolean(dataInicioExportacao && dataFimExportacao) &&
    dataInicioExportacao > dataFimExportacao;

  const manutencoesConcluidasPeriodo = useMemo(
    () =>
      filtrarManutencoesConcluidasNoPeriodo(historico, {
        inicio: dataInicioExportacao,
        fim: dataFimExportacao,
      }),
    [historico, dataInicioExportacao, dataFimExportacao],
  );

  const nomesArquivosExportacao = useMemo(
    () => construirNomesArquivosSemana(manutencoesConcluidasPeriodo),
    [manutencoesConcluidasPeriodo],
  );

  const filteredHistorico = useMemo(() => {
    return historico.filter((item) => {
      if (filters.status && item.statusManutencao !== filters.status)
        return false;
      if (
        filters.tipoManutencao &&
        item.tipoManutencao !== filters.tipoManutencao
      )
        return false;
      if (
        !matchesTextFilter(
          item.numeroOrdemManutencao,
          filters.numeroOrdemManutencao,
        )
      )
        return false;
      if (!matchesTextFilter(item.tag, filters.tag)) return false;
      if (!matchesTextFilter(item.numeroSerie, filters.numeroSerie))
        return false;
      if (!matchesTextFilter(item.tipoEquipamento, filters.tipoEquipamento))
        return false;
      if (!matchesTextFilter(item.fabricante, filters.fabricante)) return false;
      if (!matchesTextFilter(item.responsavel, filters.responsavel))
        return false;
      if (filters.dataInicio || filters.dataTermino) {
        const inicioTrabalho = item.dataInicio;

        if (!inicioTrabalho) return false;
        const fimTrabalho =
          item.dataTermino ||
          (item.statusManutencao === "CONCLUIDA" ||
          item.statusManutencao === "CANCELADA"
            ? inicioTrabalho
            : getLocalDateInput());

        if (filters.dataTermino && inicioTrabalho > filters.dataTermino)
          return false;
        if (filters.dataInicio && fimTrabalho < filters.dataInicio)
          return false;
      }
      return true;
    });
  }, [historico, filters]);
  const {
    currentPage,
    pageSize,
    pageSizeOptions,
    paginatedItems,
    selectedId,
    selectedItem,
    selectItem,
    setPage,
    setPageSize,
    totalItems,
    totalPages,
  } = usePaginatedSelection({
    items: filteredHistorico,
    getId: (inspecao) => inspecao.id,
  });

  useEffect(() => {
    let ativo = true;

    if (!selectedItem?.id) {
      setFotosRecebimento([]);
      setCarregandoFotos(false);
      return;
    }

    setCarregandoFotos(true);
    void carregarDetalhesManutencao(selectedItem.id).catch(() => {
      // Mantém os dados do resumo caso a busca de detalhes falhe.
    });
    buscarFotosRecebimento(selectedItem.id)
      .then((fotos) => {
        if (ativo) setFotosRecebimento(fotos);
      })
      .catch(() => {
        if (ativo) setFotosRecebimento([]);
      })
      .finally(() => {
        if (ativo) setCarregandoFotos(false);
      });

    return () => {
      ativo = false;
    };
  }, [selectedItem?.id, buscarFotosRecebimento, carregarDetalhesManutencao]);

  useEffect(() => {
    if (!imagemAmpliada) return;

    const fecharComEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImagemAmpliada(null);
    };
    const overflowAnterior = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", fecharComEscape);

    return () => {
      document.body.style.overflow = overflowAnterior;
      document.removeEventListener("keydown", fecharComEscape);
    };
  }, [imagemAmpliada]);

  const handleExportarPDF = async (inspecao: InspecaoManutencao) => {
    try {
      const nomeArquivo = `inspecao_manutencao_${inspecao.tag || "equipamento"}_${getLocalDateInput()}.pdf`;
      const logoPath = "/logo.png";
      await exportInspecaoToPdf(inspecao, nomeArquivo, logoPath);
    } catch (error) {
      alert("Erro ao gerar PDF: " + error);
    }
  };

  const handleAbrirModalExportar = () => {
    const semanaAtual = obterIntervaloSemana(getLocalDateInput());
    setDataInicioExportacao(semanaAtual.inicio);
    setDataFimExportacao(semanaAtual.fim);
    setProgressoExportacaoPeriodo("");
    setModalExportarAberto(true);
  };

  const handleFecharModalExportar = () => {
    if (exportandoPeriodo) return;
    setModalExportarAberto(false);
    setProgressoExportacaoPeriodo("");
  };

  const handleExportarInspecoesPeriodo = async () => {
    if (
      exportandoPeriodo ||
      intervaloExportacaoInvalido ||
      manutencoesConcluidasPeriodo.length === 0
    ) {
      return;
    }

    try {
      setExportandoPeriodo(true);
      const total = manutencoesConcluidasPeriodo.length;
      const logoPath = "/logo.png";

      for (let i = 0; i < total; i++) {
        const item = manutencoesConcluidasPeriodo[i];
        const nomeArquivo = nomesArquivosExportacao[i];
        setProgressoExportacaoPeriodo(
          `Baixando PDF ${i + 1} de ${total}: ${nomeArquivo}`,
        );

        let inspecaoCompleta = item;
        if (item.id) {
          try {
            inspecaoCompleta = await carregarDetalhesManutencao(item.id);
          } catch {
            // Mantém os dados resumidos já carregados se falhar a busca individual
          }
        }

        await exportInspecaoToPdf(inspecaoCompleta, nomeArquivo, logoPath);

        if (i < total - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 350));
        }
      }

      setModalExportarAberto(false);
      setProgressoExportacaoPeriodo("");
    } catch (error) {
      console.error("Erro ao exportar inspeções:", error);
      setAlertModal({
        isOpen: true,
        message: "Não foi possível gerar os PDFs das inspeções do período.",
      });
    } finally {
      setExportandoPeriodo(false);
    }
  };

  const handleSelecionarManutencao = (inspecao: InspecaoManutencao) => {
    selectItem(inspecao);
    if (!inspecao.id) return;
    void carregarDetalhesManutencao(inspecao.id).catch(() => {
      // O resumo já foi carregado e continua disponível caso os detalhes falhem.
    });
  };

  const validarPdf = (arquivo: File) => {
    if (!arquivo.name.toLowerCase().endsWith(".pdf")) {
      setAlertModal({
        isOpen: true,
        message: "Selecione um arquivo no formato PDF.",
      });
      return false;
    }

    if (arquivo.size > 10 * 1024 * 1024) {
      setAlertModal({
        isOpen: true,
        message: "O PDF deve ter no máximo 10 MB.",
      });
      return false;
    }

    return true;
  };

  const handleAnexarPdfs = async (arquivos: File[]) => {
    if (!arquivos.length || !selectedItem?.id) return;
    if (!arquivos.every(validarPdf)) return;

    try {
      setEnviandoAnexoPdf(true);
      for (const arquivo of arquivos) {
        await anexarPdf(selectedItem.id, arquivo);
      }
    } catch (error: any) {
      setAlertModal({
        isOpen: true,
        message:
          error.response?.data?.message || "Não foi possível anexar o PDF.",
      });
    } finally {
      setEnviandoAnexoPdf(false);
    }
  };

  const handleSubstituirPdf = async (anexoId: string, arquivo?: File) => {
    if (!arquivo || !selectedItem?.id || !validarPdf(arquivo)) return;

    try {
      setAnexoEmOperacao(anexoId);
      await substituirAnexoPdf(selectedItem.id, anexoId, arquivo);
    } catch (error: any) {
      setAlertModal({
        isOpen: true,
        message: error.response?.data?.message || "Não foi possível substituir o PDF.",
      });
    } finally {
      setAnexoEmOperacao(null);
    }
  };

  const handleExcluirPdf = async (anexoId: string) => {
    if (!selectedItem?.id || !window.confirm("Excluir este certificado?")) return;

    try {
      setAnexoEmOperacao(anexoId);
      await removerAnexoPdf(selectedItem.id, anexoId);
    } catch (error: any) {
      setAlertModal({
        isOpen: true,
        message: error.response?.data?.message || "Não foi possível excluir o PDF.",
      });
    } finally {
      setAnexoEmOperacao(null);
    }
  };

  const handleEditarInspecao = (inspecao: InspecaoManutencao) => {
    if (!selectedItem?.id || salvandoInspecao) return;
    if (
      selectedItem.statusManutencao === "CONCLUIDA" ||
      selectedItem.statusManutencao === "CANCELADA"
    ) {
      setAlertModal({
        isOpen: true,
        message:
          selectedItem.statusManutencao === "CANCELADA"
            ? "Manutenções canceladas não podem ser alteradas."
            : "Manutenções concluídas não podem ser alteradas.",
      });
      return;
    }

    setSalvandoInspecao(true);
    atualizarInspecaoConcluida(selectedItem.id, inspecao)
      .then(() => {
        setModo("lista");
        alert("Inspeção salva com sucesso!");
      })
      .catch((error) => {
        console.error("Erro ao salvar inspeção:", error);
        const apiMessage = Array.isArray(error.response?.data?.message)
          ? error.response.data.message.join(", ")
          : error.response?.data?.message;
        const fallbackMessage =
          error.response?.status === 413
            ? "As fotos anexadas excederam o tamanho máximo permitido pelo servidor."
            : "Não foi possível salvar a inspeção.";
        alert(apiMessage || fallbackMessage);
      })
      .finally(() => {
        setSalvandoInspecao(false);
      });
  };

  const handleEditarDetalhes = (inspecao: InspecaoManutencao) => {
    if (!selectedItem?.id) return;
    if (
      selectedItem.statusManutencao === "CONCLUIDA" ||
      selectedItem.statusManutencao === "CANCELADA"
    ) {
      setAlertModal({
        isOpen: true,
        message:
          selectedItem.statusManutencao === "CANCELADA"
            ? "Esta manutenção foi cancelada e não pode ser editada."
            : "Esta manutenção já foi concluída e não pode ser editada.",
      });
      return;
    }

    atualizarInspecao(selectedItem.id, inspecao)
      .then(() => {
        setModo("lista");
        alert("Detalhes atualizados com sucesso!");
      })
      .catch((error) => {
        console.error("Erro ao atualizar detalhes:", error);
        alert(
          error.response?.data?.message ||
            "Não foi possível atualizar os detalhes.",
        );
      });
  };

  const handleStatusSelecionado = (status: string) => {
    if (!selectedItem || status === selectedItem.statusManutencao) {
      setStatusEscolhido(null);
      setConfirmandoStatus(false);
      return;
    }
    if (status === "CONCLUIDA" && !isDouglasUser()) {
      setAlertModal({
        isOpen: true,
        message: "Você não tem autorização para concluir o status.",
      });
      return;
    }
    if (status === "CANCELADA" && !isDouglasUser()) {
      setAlertModal({
        isOpen: true,
        message: "Você não tem autorização para cancelar a manutenção.",
      });
      return;
    }
    setStatusEscolhido(status);
    setConfirmandoStatus(false);
  };

  const confirmarAlteracaoStatus = async () => {
    if (!selectedItem || !statusEscolhido || !confirmandoStatus) return;
    if (statusEscolhido === "CONCLUIDA" && !isDouglasUser()) {
      setAlertModal({
        isOpen: true,
        message: "Você não tem autorização para concluir o status.",
      });
      return;
    }
    if (statusEscolhido === "CANCELADA" && !isDouglasUser()) {
      setAlertModal({
        isOpen: true,
        message: "Você não tem autorização para cancelar a manutenção.",
      });
      return;
    }

    const hoje = getLocalDateInput();
    const atualizacao: InspecaoManutencao = {
      ...selectedItem,
      statusManutencao: statusEscolhido as InspecaoManutencao["statusManutencao"],
      responsavelRevisao:
        statusEscolhido === "CONCLUIDA"
          ? "Douglas Moreira Alves"
          : selectedItem.responsavelRevisao,
      dataInicio:
        statusEscolhido === "EM_MANUTENCAO" && !selectedItem.dataInicio
          ? hoje
          : selectedItem.dataInicio,
      dataTermino:
        statusEscolhido === "CONCLUIDA" ? selectedItem.dataTermino || hoje : selectedItem.dataTermino,
      dataParalisacao:
        statusEscolhido === "PARALISADA" ? selectedItem.dataParalisacao || hoje : "",
    };

    try {
      setSalvandoStatus(true);
      await atualizarInspecao(selectedItem.id!, atualizacao);
      setStatusEscolhido(null);
      setConfirmandoStatus(false);
    } catch (error: any) {
      setAlertModal({
        isOpen: true,
        message: error.response?.data?.message || "Não foi possível alterar o status.",
      });
    } finally {
      setSalvandoStatus(false);
    }
  };

  const handleCriarNova = (inspecao: InspecaoManutencao) => {
    adicionarInspecao(inspecao)
      .then(() => {
        setModo("lista");
        alert("Manutenção criada com sucesso!");
      })
      .catch((error) => {
        console.error("Erro ao criar manutenção:", error);
        alert(
          error.response?.data?.message ||
            "Não foi possível criar a manutenção.",
        );
      });
  };

  if (modo === "editar-inspecao" && selectedItem) {
    return (
      <div className="manutencao-container">
        <FormularioInspecaoManutencao
          inspecaoInicial={selectedItem}
          onSalvar={handleEditarInspecao}
          onCancelar={() => setModo("lista")}
          isEditing
          salvando={salvandoInspecao}
        />
      </div>
    );
  }

  if (modo === "criar-nova") {
    const novaOM = criarInspecaoVazia();
    // Autocalcular número da OM
    const ultimoNumero = historico.reduce((max, item) => {
      const num = item.numeroOrdemManutencao || 0;
      return num > max ? num : max;
    }, 0);
    novaOM.numeroOrdemManutencao = ultimoNumero + 1;

    return (
      <div className="manutencao-page">
        <h2>Ordens de Manutenção</h2>
        <ModalEditarDetalhesManutencao
          inspecao={novaOM}
          onSalvar={handleCriarNova}
          onCancelar={() => setModo("lista")}
          titulo="Criar Nova Manutenção"
          isCreating
        />
      </div>
    );
  }

  return (
    <div className="manutencao-page">
      <div className="page-header">
        <h2>Ordens de Manutenção</h2>
        <div className="page-toolbar">
          {!isOperational ? (
            <button
              className="btn-primary"
              onClick={() => setModo("criar-nova")}
            >
              Gerar Ordem de Manutenção
            </button>
          ) : null}
          <button
            type="button"
            className="btn-primary"
            onClick={handleAbrirModalExportar}
          >
            Exportar Inspeções
          </button>
        </div>
      </div>

      <div className="page-content">
        <div className="page-list-section">
          <FilterPanel
            filters={filters}
            onFiltersChange={updateFilters}
            fields={[
              {
                key: "status",
                label: "Status",
                type: "select",
                options: [
                  { value: "EM_QUARENTENA", label: "Em quarentena" },
                  { value: "PENDENTE", label: "Pendente" },
                  { value: "EM_MANUTENCAO", label: "Em Manutenção" },
                  { value: "OPERACIONAL", label: "Operacional" },
                  { value: "PARALISADA", label: "Paralisada" },
                  { value: "CONCLUIDA", label: "Concluída" },
                  { value: "CANCELADA", label: "Cancelada" },
                ],
              },
              {
                key: "tipoManutencao",
                label: "Tipo de manutenção",
                type: "select",
                options: [
                  { value: "CORRETIVA", label: "Corretiva" },
                  { value: "PREVENTIVA", label: "Preventiva" },
                ],
              },
              {
                key: "numeroOrdemManutencao",
                label: "Ordem de Manutenção",
                type: "text",
                placeholder: "Digite a ordem de manutenção",
                options: numeroOrdemManutencaoOptions,
              },
              {
                key: "tag",
                label: "TAG",
                type: "text",
                placeholder: "Digite a TAG",
                options: tagOptions,
              },
              {
                key: "numeroSerie",
                label: "Série",
                type: "text",
                placeholder: "Digite a série",
                options: numeroSerieOptions,
              },
              {
                key: "tipoEquipamento",
                label: "Tipo de equipamento",
                type: "text",
                placeholder: "Digite o tipo",
                options: tipoEquipamentoOptions,
              },
              {
                key: "fabricante",
                label: "Fabricante",
                type: "text",
                placeholder: "Digite o fabricante",
                options: fabricanteOptions,
              },
              {
                key: "responsavel",
                label: "Executado por",
                type: "text",
                placeholder: "Digite o responsável",
                options: responsavelOptions,
              },
              {
                key: "dataInicio",
                label: "Data início",
                type: "date",
              },
              {
                key: "dataTermino",
                label: "Data fim",
                type: "date",
              },
            ]}
            titulo="Filtros"
          />
          <h3>Histórico de Manutenções ({filteredHistorico.length})</h3>
          {loading ? (
            <p>Carregando manutenções...</p>
          ) : error ? (
            <p className="error-message">Erro ao carregar manutenções: {error}</p>
          ) : filteredHistorico.length === 0 ? (
            <p>Nenhuma manutenção registrada</p>
          ) : (
            <>
              <ul className="page-list">
                {paginatedItems.map((inspecao) => (
                  <li
                    key={inspecao.id}
                    className={selectedId === inspecao.id ? "active" : ""}
                    onClick={() => handleSelecionarManutencao(inspecao)}
                  >
                    <strong className="equipamento-tipo-card">
                      {inspecao.tipoEquipamento || "Tipo não informado"}
                    </strong>
                    <small className="equipamento-tag-card">
                      {inspecao.tag || "TAG não informada"}
                    </small>
                    <small className="equipamento-status-card">
                      {STATUS_LABELS[inspecao.statusManutencao] ||
                        inspecao.statusManutencao ||
                        "-"}
                    </small>
                    <small className="equipamento-ordem-card">
                      OM #{inspecao.numeroOrdemManutencao ?? "-"}
                    </small>
                  </li>
                ))}
              </ul>
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={totalItems}
                pageSize={pageSize}
                pageSizeOptions={pageSizeOptions}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>
          )}
        </div>

        <div className="page-detail-section">
          {selectedItem ? (
            <div className="manutencao-detail">
              <h2>Detalhes</h2>
              <div className="page-detail-grid">
                <div className="detail-item">
                  <label>Ordem de Manutenção:</label>
                  <p>{selectedItem.numeroOrdemManutencao ?? "-"}</p>
                </div>
                <div className="detail-item">
                  <label>TAG:</label>
                  <p>{selectedItem.tag || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Série:</label>
                  <p>{selectedItem.numeroSerie || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Tipo de Equipamento:</label>
                  <p>{selectedItem.tipoEquipamento || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Tipo de Manutenção:</label>
                  <p>
                    {TIPO_MANUTENCAO_LABELS[selectedItem.tipoManutencao] ||
                      selectedItem.tipoManutencao ||
                      "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Local da Manutenção:</label>
                  <p>{selectedItem.localManutencao || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Destino:</label>
                  <p>
                    {selectedItem.destino === "ESTOQUE"
                      ? "Estoque"
                      : selectedItem.destino === "OPERACAO"
                        ? "Operação"
                        : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Fabricante:</label>
                  <p>{selectedItem.fabricante || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Modelo:</label>
                  <p>{selectedItem.modelo || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Data de Início:</label>
                  <p>
                    {selectedItem.dataInicio
                      ? formatDatePtBr(selectedItem.dataInicio)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Retorno à Base:</label>
                  <p>
                    {selectedItem.dataRetornoBase
                      ? formatDatePtBr(selectedItem.dataRetornoBase)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Previsão de Término:</label>
                  <p>
                    {selectedItem.previsaoTermino
                      ? formatDatePtBr(selectedItem.previsaoTermino)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Data de Término:</label>
                  <p>
                    {selectedItem.dataTermino
                      ? formatDatePtBr(selectedItem.dataTermino)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Validade do Equipamento:</label>
                  <p>
                    {selectedItem.validade
                      ? formatDatePtBr(selectedItem.validade)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Data de Paralisação:</label>
                  <p>
                    {selectedItem.dataParalisacao
                      ? formatDatePtBr(selectedItem.dataParalisacao)
                      : "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Executado por:</label>
                  <p>{selectedItem.responsavel || "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Revisado por:</label>
                  <p>
                    {selectedItem.statusManutencao === "CONCLUIDA"
                      ? "Douglas Moreira Alves"
                      : selectedItem.responsavelRevisao || "-"}
                  </p>
                </div>
                <div className="detail-item">
                  <label>Status:</label>
                  <select
                    className="status-choice"
                    value={statusEscolhido ?? selectedItem.statusManutencao ?? ""}
                    disabled={
                      selectedItem.statusManutencao === "CONCLUIDA" ||
                      selectedItem.statusManutencao === "CANCELADA" ||
                      salvandoStatus
                    }
                    onChange={(event) => handleStatusSelecionado(event.target.value)}
                  >
                    <option value="EM_QUARENTENA">Em quarentena</option>
                    <option value="PENDENTE">Pendente</option>
                    <option value="EM_MANUTENCAO">Em manutenção</option>
                    <option value="OPERACIONAL">Operacional</option>
                    <option value="PARALISADA">Paralisada</option>
                    <option
                      value="CONCLUIDA"
                      disabled={!isDouglasUser() && selectedItem.statusManutencao !== "CONCLUIDA"}
                    >
                      Concluída{!isDouglasUser() && selectedItem.statusManutencao !== "CONCLUIDA" ? " (Sem autorização)" : ""}
                    </option>
                    <option
                      value="CANCELADA"
                      disabled={!isDouglasUser() && selectedItem.statusManutencao !== "CANCELADA"}
                    >
                      Cancelada{!isDouglasUser() && selectedItem.statusManutencao !== "CANCELADA" ? " (Sem autorização)" : ""}
                    </option>
                  </select>
                  {statusEscolhido && (
                    <div className="status-confirmacao">
                      <label>
                        <input
                          type="checkbox"
                          checked={confirmandoStatus}
                          onChange={(event) => setConfirmandoStatus(event.target.checked)}
                        />
                        Confirmo que desejo alterar o status
                      </label>
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!confirmandoStatus || salvandoStatus}
                        onClick={() => void confirmarAlteracaoStatus()}
                      >
                        {salvandoStatus ? "Salvando..." : "Confirmar status"}
                      </button>
                    </div>
                  )}
                </div>
                <div className="detail-item">
                  <label>Dias em quarentena:</label>
                  <p>{selectedItem.diasEsperaManutencao ?? "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Dias em Manutenção:</label>
                  <p>{selectedItem.diasManutencao ?? "-"}</p>
                </div>
                <div className="detail-item">
                  <label>Dias em Paralisação:</label>
                  <p>{selectedItem.diasParalisacao ?? "-"}</p>
                </div>
              </div>

              <div className="documents-section">
                <h3>Fotos do Recebimento (Axis Check)</h3>
                {carregandoFotos ? (
                  <p className="sem-observacoes">Carregando fotos...</p>
                ) : fotosRecebimento.length > 0 ? (
                  <div className="fotos-recebimento-grid">
                    {fotosRecebimento.map((foto) => (
                      <figure key={foto.id} className="foto-recebimento-item">
                        <button
                          type="button"
                          className="foto-ampliar-button"
                          aria-label={`Ampliar ${foto.tipoFoto}`}
                          onClick={() =>
                            setImagemAmpliada({
                              src: foto.url,
                              alt: `${foto.tipoFoto} - ${selectedItem.tag || "equipamento"}`,
                              legenda: foto.tipoFoto,
                            })
                          }
                        >
                          <img
                            src={foto.url}
                            alt={`${foto.tipoFoto} - ${selectedItem.tag || "equipamento"}`}
                            loading="lazy"
                          />
                        </button>
                        <figcaption>
                          <span>{foto.tipoFoto}</span>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <p className="sem-observacoes">
                    Nenhuma foto de recebimento vinculada.
                  </p>
                )}
              </div>

              {Boolean(
                selectedItem.imagensAnexadas &&
                  selectedItem.imagensAnexadas.length > 0,
              ) && (
                <div className="documents-section">
                  <h3>Fotos da Inspeção de Manutenção</h3>
                  {selectedItem.imagensAnexadas &&
                  selectedItem.imagensAnexadas.length > 0 ? (
                    <div className="fotos-recebimento-grid">
                      {selectedItem.imagensAnexadas.map((imagem, index) => (
                        <figure
                          key={`${selectedItem.id}-inspecao-${index}`}
                          className="foto-recebimento-item"
                        >
                          <button
                            type="button"
                            className="foto-ampliar-button"
                            aria-label={`Ampliar foto ${index + 1}`}
                            onClick={() =>
                              setImagemAmpliada({
                                src: imagem,
                                alt: `Foto ${index + 1} da inspeção - ${selectedItem.tag || "equipamento"}`,
                                legenda: `Foto ${index + 1}`,
                              })
                            }
                          >
                            <img
                              src={imagem}
                              alt={`Foto ${index + 1} da inspeção - ${selectedItem.tag || "equipamento"}`}
                              loading="lazy"
                            />
                          </button>
                          <figcaption>
                            <span>Foto {index + 1}</span>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  ) : (
                    <p className="sem-observacoes">
                      Nenhuma foto foi adicionada à inspeção.
                    </p>
                  )}
                </div>
              )}

              <div className="documents-section">
                <h3>Observações</h3>
                <div className="observacoes-historico-view">
                  {selectedItem.observacoesHistorico &&
                  selectedItem.observacoesHistorico.length > 0 ? (
                    selectedItem.observacoesHistorico.map((obs, index) => (
                      <div
                        key={obs.id || index}
                        className="observacao-item-view"
                      >
                        <strong>{formatDatePtBr(obs.data)}</strong>
                        <p>{obs.texto.trim()}</p>
                      </div>
                    ))
                  ) : (
                    <p className="sem-observacoes">
                      Nenhuma observação registrada.
                    </p>
                  )}
                </div>
              </div>

              <div className="documents-section">
                <h3>Certificados</h3>
                {selectedItem.anexosPdf && selectedItem.anexosPdf.length > 0 ? (
                  <div className="anexos-pdf-lista">
                    {selectedItem.anexosPdf.map((anexo) => (
                      <div className="anexo-pdf-item" key={anexo.id}>
                        <a
                          className="anexo-pdf-link"
                          href={anexo.caminhoArquivo}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {anexo.nomeArquivo}
                        </a>
                        <div className="anexo-pdf-acoes">
                          <label className="anexo-pdf-alterar">
                            <span>{anexoEmOperacao === anexo.id ? "Alterando..." : "Alterar"}</span>
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              disabled={anexoEmOperacao !== null}
                              onChange={(event) => {
                                void handleSubstituirPdf(anexo.id, event.target.files?.[0]);
                                event.target.value = "";
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            className="anexo-pdf-excluir"
                            disabled={anexoEmOperacao !== null}
                            onClick={() => void handleExcluirPdf(anexo.id)}
                          >
                            {anexoEmOperacao === anexo.id ? "Excluindo..." : "Excluir"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="sem-observacoes">Nenhum certificado anexado.</p>
                )}
                <label className="anexo-pdf-upload">
                  <span>
                    {enviandoAnexoPdf
                      ? "Enviando PDF..."
                      : "Anexar certificados"}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    multiple
                    disabled={enviandoAnexoPdf}
                    onChange={(event) => {
                      void handleAnexarPdfs(Array.from(event.target.files || []));
                      event.target.value = "";
                    }}
                  />
                </label>
                <small className="anexo-pdf-hint">
                  Selecione quantos certificados precisar. Somente PDF, máximo de 10 MB por arquivo.
                </small>
              </div>

              <div className="inspecao-mini-tab">
                <h3>Inspeção</h3>
                <div className="inspecao-content">
                  <div className="avaliacao-item">
                    <label>Avaliação Final:</label>
                    <span
                      className={`badge badge-${selectedItem.avaliacaoFinal === "CONFORME" ? "success" : "danger"}`}
                    >
                      {selectedItem.avaliacaoFinal || "-"}
                    </span>
                  </div>
                  <div className="inspecao-actions">
                    <button
                      onClick={() => {
                        if (
                          selectedItem.statusManutencao === "EM_MANUTENCAO" ||
                          selectedItem.statusManutencao === "OPERACIONAL" ||
                          selectedItem.statusManutencao === "CONCLUIDA" ||
                          selectedItem.statusManutencao === "CANCELADA"
                        ) {
                          setModo("editar-inspecao");
                        } else {
                          setAlertModal({
                            isOpen: true,
                            message:
                              "A inspeção de manutenção só pode ser preenchida quando o status for 'Em manutenção'.",
                          });
                        }
                      }}
                      className="btn-primary"
                    >
                      {selectedItem.statusManutencao === "CONCLUIDA" ||
                      selectedItem.statusManutencao === "OPERACIONAL" ||
                      selectedItem.statusManutencao === "CANCELADA"
                        ? "Visualizar Inspeção"
                        : "Preencher Inspeção"}
                    </button>
                    <button
                      onClick={() => handleExportarPDF(selectedItem)}
                      className="btn-primary"
                    >
                      Exportar PDF
                    </button>
                  </div>
                </div>
              </div>

              <div className="action-buttons">
                <button
                  onClick={() => {
                    if (
                      selectedItem.statusManutencao === "CONCLUIDA" ||
                      selectedItem.statusManutencao === "CANCELADA"
                    ) {
                      setAlertModal({
                        isOpen: true,
                        message:
                          selectedItem.statusManutencao === "CANCELADA"
                            ? "Esta manutenção foi cancelada e não pode ser editada."
                            : "Esta manutenção já foi concluída e não pode ser editada.",
                      });
                      return;
                    }
                    setModo("editar-detalhes");
                  }}
                  className="btn-primary"
                  disabled={
                    selectedItem.statusManutencao === "CONCLUIDA" ||
                    selectedItem.statusManutencao === "CANCELADA"
                  }
                >
                  Editar Detalhes
                </button>
              </div>

              {modo === "editar-detalhes" && (
                <ModalEditarDetalhesManutencao
                  inspecao={selectedItem}
                  onSalvar={handleEditarDetalhes}
                  onCancelar={() => setModo("lista")}
                />
              )}
            </div>
          ) : (
            <div className="empty-state">
              <p>Selecione uma manutenção para visualizar detalhes</p>
            </div>
          )}
        </div>
      </div>

      {imagemAmpliada && (
        <div
          className="imagem-ampliada-overlay"
          onClick={() => setImagemAmpliada(null)}
        >
          <div
            className="imagem-ampliada-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Visualização ampliada: ${imagemAmpliada.legenda}`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="imagem-ampliada-fechar"
              aria-label="Fechar imagem ampliada"
              onClick={() => setImagemAmpliada(null)}
              autoFocus
            >
              &times;
            </button>
            <img src={imagemAmpliada.src} alt={imagemAmpliada.alt} />
            <p>{imagemAmpliada.legenda}</p>
          </div>
        </div>
      )}

      {modalExportarAberto && (
        <div
          className="exportar-semana-overlay"
          onClick={handleFecharModalExportar}
        >
          <div
            className="exportar-semana-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Exportar inspeções em PDF"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="exportar-semana-header">
              <h3>Exportar Inspeções</h3>
              <button
                type="button"
                className="exportar-semana-fechar"
                aria-label="Fechar"
                disabled={exportandoPeriodo}
                onClick={handleFecharModalExportar}
              >
                &times;
              </button>
            </div>

            <div className="exportar-semana-body">
              <p className="exportar-semana-subtitulo">
                Selecione o intervalo de <strong>data de conclusão</strong> para
                baixar os arquivos <strong>.pdf</strong> individuais de cada
                manutenção <strong>Concluída</strong> no período.
              </p>

              <div className="exportar-semana-seletor">
                <div className="exportar-periodo-grid">
                  <label className="exportar-periodo-campo">
                    <span>Data inicial</span>
                    <input
                      type="date"
                      value={dataInicioExportacao}
                      disabled={exportandoPeriodo}
                      onChange={(event) =>
                        setDataInicioExportacao(event.target.value)
                      }
                    />
                  </label>

                  <label className="exportar-periodo-campo">
                    <span>Data final</span>
                    <input
                      type="date"
                      value={dataFimExportacao}
                      min={dataInicioExportacao || undefined}
                      disabled={exportandoPeriodo}
                      onChange={(event) =>
                        setDataFimExportacao(event.target.value)
                      }
                    />
                  </label>
                </div>

                {intervaloExportacaoInvalido && (
                  <p className="exportar-periodo-erro">
                    A data inicial deve ser anterior ou igual à data final.
                  </p>
                )}
              </div>

              <div className="exportar-semana-resumo">
                <strong>
                  {manutencoesConcluidasPeriodo.length}{" "}
                  {manutencoesConcluidasPeriodo.length === 1
                    ? "manutenção concluída encontrada"
                    : "manutenções concluídas encontradas"}
                </strong>
              </div>

              {manutencoesConcluidasPeriodo.length > 0 ? (
                <ul className="exportar-semana-lista">
                  {manutencoesConcluidasPeriodo.map((item, index) => (
                    <li
                      key={item.id || `${nomesArquivosExportacao[index]}-${index}`}
                    >
                      <span className="exportar-semana-arquivo">
                        {nomesArquivosExportacao[index]}
                      </span>
                      <span className="exportar-semana-meta">
                        OM #{item.numeroOrdemManutencao ?? "-"} &bull; Conclusão:{" "}
                        {formatDatePtBr(item.dataTermino)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="exportar-semana-vazio">
                  {intervaloExportacaoInvalido
                    ? "Ajuste as datas para visualizar as manutenções concluídas."
                    : dataInicioExportacao && dataFimExportacao
                      ? `Nenhuma manutenção concluída entre ${formatDatePtBr(dataInicioExportacao)} e ${formatDatePtBr(dataFimExportacao)}.`
                      : "Informe a data inicial e a data final para listar as inspeções."}
                </p>
              )}

              {progressoExportacaoPeriodo && (
                <p className="exportar-semana-progresso">
                  {progressoExportacaoPeriodo}
                </p>
              )}
            </div>

            <div className="exportar-semana-footer">
              <button
                type="button"
                className="exportar-semana-cancelar"
                disabled={exportandoPeriodo}
                onClick={handleFecharModalExportar}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  exportandoPeriodo ||
                  intervaloExportacaoInvalido ||
                  manutencoesConcluidasPeriodo.length === 0
                }
                onClick={() => void handleExportarInspecoesPeriodo()}
              >
                {exportandoPeriodo
                  ? "Exportando..."
                  : `Baixar PDFs (${manutencoesConcluidasPeriodo.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      <AlertModal
        isOpen={alertModal.isOpen}
        title="Atenção"
        message={alertModal.message}
        onClose={() => setAlertModal({ isOpen: false, message: "" })}
        type="warning"
      />
    </div>
  );
};
