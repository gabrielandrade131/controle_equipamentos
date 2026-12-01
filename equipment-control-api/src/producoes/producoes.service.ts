import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProducaoDto } from './dto/update-producao.dto';
import { CreateObservacaoDto } from './dto/create-observacao.dto';
import { CreateHistoricoEquipamentoDto } from './dto/create-historico-equipamento.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { UpdateRegistroInspecaoDto } from './dto/update-registro-inspecao.dto';
import { Prisma, StatusProducao as PrismaStatusProducao } from '@prisma/client';
import { FilterProducaoDto } from './dto/filter-producao.dto';
import * as ExcelJS from 'exceljs';
import { isAdminUser, AuthenticatedUser } from '../auth/user-permissions';
import { normalizarTag } from '../common/utils/tag.util';

@Injectable()
export class ProducoesService {
  constructor(private prisma: PrismaService) {}

  private parseDateInput(data?: string | Date | null): Date | null {
    if (!data) {
      return null;
    }

    if (data instanceof Date) {
      return data;
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      return new Date(`${data}T12:00:00.000Z`);
    }

    return new Date(data);
  }

  private normalizarInicioDoDiaUTC(data: Date): Date {
    return new Date(
      Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate()),
    );
  }

  private mesmaData(a?: Date | null, b?: Date | null): boolean {
    if (!a && !b) {
      return true;
    }

    if (!a || !b) {
      return false;
    }

    return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
  }

  private montarNumeroSerie(
    modelo?: string | null,
    numeroLote?: number | null,
    numeroOrdem?: number | null,
  ): string | null {
    if (!modelo || !numeroLote || !numeroOrdem) {
      return null;
    }
    return `${modelo}-${numeroLote}-${numeroOrdem}`;
  }

  private montarDescricao(
    nomeTipoEquipamento?: string | null,
    descricaoComplemento?: string | null,
  ): string | null {
    if (!nomeTipoEquipamento && !descricaoComplemento) {
      return null;
    }
    if (!nomeTipoEquipamento) {
      return descricaoComplemento?.trim() || null;
    }
    if (!descricaoComplemento) {
      return nomeTipoEquipamento.trim();
    }

    return `${nomeTipoEquipamento.trim()} ${descricaoComplemento?.trim() || ''}`;
  }

  private calcularDiasProducao(
    dataInicio?: Date | null,
    dataTermino?: Date | null,
  ): number | null {
    if (!dataInicio) {
      return null;
    }
    const dataFinal = dataTermino ?? new Date();

    const inicio = this.normalizarInicioDoDiaUTC(new Date(dataInicio));
    const fim = this.normalizarInicioDoDiaUTC(new Date(dataFinal));

    const diffMs = fim.getTime() - inicio.getTime();
    const diffDias = Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;

    return diffDias >= 1 ? diffDias : 1;
  }

  private adicionarDiasProducao<
    T extends {
      dataSolicitacao?: Date | null;
      dataInicio?: Date | null;
      dataParalisacao?: Date | null;
      dataNecessidade?: Date | null;
      previsaoTermino?: Date | null;
      dataTermino?: Date | null;
      statusProducao?: string | null;
    },
  >(producao: T) {
    const deveCalcular =
      producao.statusProducao === 'EM_ANDAMENTO' ||
      producao.statusProducao === 'OPERACIONAL';
    const deveCalcularParalisacao = producao.statusProducao === 'PARALISADA';

    const prazo = this.calcularPrazoProducao(
      producao.statusProducao ?? null,
      producao.dataNecessidade ?? null,
      producao.previsaoTermino ?? null,
      producao.dataTermino ?? null,
    );

    return {
      ...producao,

      diasSolicitacao: this.calcularDiasProducao(
        producao.dataSolicitacao ?? null,
        producao.dataInicio ?? null,
      ),

      diasProducao: deveCalcular
        ? this.calcularDiasProducao(
            producao.dataInicio ?? null,
            producao.dataTermino ?? null,
          )
        : null,
      diasParalisacao: deveCalcularParalisacao
        ? this.calcularDiasProducao(
            producao.dataParalisacao ?? null,
            producao.dataTermino ?? null,
          )
        : null,

      situacaoPrazo: prazo.situacaoPrazo,
      resultadoPrazo: prazo.resultadoPrazo,
    };
  }

  private normalizarProducao<
    T extends {
      descricao?: string | null;
      loteProducao?: {
        numeroLote?: number | null;
        modelo?: string | null;
        descricao?: string | null;
        solicitante?: string | null;
        dataSolicitacao?: Date | null;
        dataNecessidade?: Date | null;
        dataInicio?: Date | null;
        dataParalisacao?: Date | null;
        previsaoTermino?: Date | null;
        dataTermino?: Date | null;
        statusProducao?: string | null;
        tipoEquipamentoId?: string | null;
        tipoEquipamento?: unknown;
      } | null;
    },
  >(producao: T) {
    const lote = producao.loteProducao;

    return this.adicionarDiasProducao({
      ...producao,
      numeroLote: lote?.numeroLote ?? null,
      loteProducao: lote ?? null,
      modelo: lote?.modelo ?? null,
      descricao: lote?.descricao ?? producao.descricao ?? null,
      solicitante: lote?.solicitante ?? null,
      dataSolicitacao: lote?.dataSolicitacao ?? null,
      dataNecessidade: lote?.dataNecessidade ?? null,
      dataInicio: lote?.dataInicio ?? null,
      dataParalisacao: lote?.dataParalisacao ?? null,
      previsaoTermino: lote?.previsaoTermino ?? null,
      dataTermino: lote?.dataTermino ?? null,
      statusProducao: lote?.statusProducao ?? null,
      tipoEquipamentoId: lote?.tipoEquipamentoId ?? null,
      tipoEquipamento: lote?.tipoEquipamento ?? null,
    });
  }

  private formartarValor(value: unknown): string | null {
    if (value === null || value === undefined) {
      return null;
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    return String(value);
  }

  private obterPrevisaoTermino(data: UpdateProducaoDto): string | undefined {
    return data.previsaoTermino ?? data.dataPrevisao;
  }

  private calcularPrazoProducao(
    statusProducao?: string | null,
    dataNecessidade?: Date | null,
    previsaoTermino?: Date | null,
    dataTermino?: Date | null,
  ): {
    situacaoPrazo: 'NO_PRAZO' | 'ATENCAO' | 'ATRASADA' | 'CONCLUIDA' | null;
    resultadoPrazo: 'CONCLUIDA_NO_PRAZO' | 'CONCLUIDA_COM_ATRASO' | null;
  } {
    const dataBasePrazo = dataNecessidade ?? previsaoTermino;

    if (!dataBasePrazo) {
      return {
        situacaoPrazo: null,
        resultadoPrazo: null,
      };
    }

    const prazo = this.normalizarInicioDoDiaUTC(new Date(dataBasePrazo));

    if (statusProducao === 'CONCLUIDA') {
      if (!dataTermino) {
        return {
          situacaoPrazo: 'CONCLUIDA',
          resultadoPrazo: null,
        };
      }

      const termino = this.normalizarInicioDoDiaUTC(new Date(dataTermino));

      return {
        situacaoPrazo: 'CONCLUIDA',
        resultadoPrazo:
          termino.getTime() <= prazo.getTime()
            ? 'CONCLUIDA_NO_PRAZO'
            : 'CONCLUIDA_COM_ATRASO',
      };
    }

    const hoje = this.normalizarInicioDoDiaUTC(new Date());

    if (hoje.getTime() < prazo.getTime()) {
      return {
        situacaoPrazo: 'NO_PRAZO',
        resultadoPrazo: null,
      };
    }

    if (hoje.getTime() === prazo.getTime()) {
      return {
        situacaoPrazo: 'ATENCAO',
        resultadoPrazo: null,
      };
    }

    return {
      situacaoPrazo: 'ATRASADA',
      resultadoPrazo: null,
    };
  }

  private montarWhere(filters: FilterProducaoDto): Prisma.EquipmentWhereInput {
    const where: Prisma.EquipmentWhereInput = {
      ativo: true,
    };
    const loteProducaoWhere: Prisma.LoteProducaoWhereInput = {};

    if (filters.numeroOrdem) {
      where.numeroOrdem = filters.numeroOrdem;
    }

    if (filters.numeroSerie) {
      where.numeroSerie = {
        contains: filters.numeroSerie,
        mode: 'insensitive',
      };
    }

    if (filters.modelo) {
      loteProducaoWhere.modelo = {
        contains: filters.modelo,
        mode: 'insensitive',
      };
    }

    if (filters.tag) {
      where.tag = {
        contains: filters.tag.trim().toUpperCase(),
        mode: 'insensitive',
      };
    }

    if (filters.statusProducao) {
      loteProducaoWhere.statusProducao = filters.statusProducao;
    }

    if (filters.tipoEquipamentoId) {
      loteProducaoWhere.tipoEquipamentoId = filters.tipoEquipamentoId;
    }

    if (Object.keys(loteProducaoWhere).length > 0) {
      where.loteProducao = {
        is: loteProducaoWhere,
      };
    }

    return where;
  }

  private resolverOrdenacao(filters: FilterProducaoDto) {
    const allowedSortBy = [
      'criadoEm',
      'dataSolicitacao',
      'dataInicio',
      'previsaoTermino',
      'dataTermino',
      'numeroOrdem',
      'modelo',
      'statusProducao',
    ] as const;

    const sortBy = filters.sortBy ?? 'criadoEm';
    if (!allowedSortBy.includes(sortBy)) {
      throw new BadRequestException(
        `sortBy inválido: ${String(sortBy)}. Use: ${allowedSortBy.join(', ')}.`,
      );
    }

    const sortOrder = filters.sortOrder ?? 'desc';
    if (sortOrder !== 'asc' && sortOrder !== 'desc') {
      throw new BadRequestException(
        `sortOrder inválido: ${String(sortOrder)}. Use: asc ou desc.`,
      );
    }

    return { sortBy, sortOrder };
  }

  async findAll(filters: FilterProducaoDto) {
    const where = this.montarWhere(filters);

    const page = filters.page ?? 1;
    const limit = filters.limit;
    const skip = limit ? (page - 1) * limit : undefined;
    const { sortBy, sortOrder } = this.resolverOrdenacao(filters);

    const [data, total] = await Promise.all([
      this.prisma.equipment.findMany({
        where,
        include: {
          loteProducao: {
            include: {
              tipoEquipamento: true,
            },
          },
          itensSeriados: true,
          observacoes: {
            orderBy: {
              criadoEm: 'desc',
            },
          },
          registrosInspecaoMontagem: {
            orderBy: {
              ordem: 'asc',
            },
          },
          historicoAlteracoes: {
            orderBy: {
              criadoEm: 'desc',
            },
          },
        },
        orderBy: {
          [sortBy]: sortOrder,
        },
        ...(skip !== undefined ? { skip } : {}),
        ...(limit !== undefined ? { take: limit } : {}),
      }),
      this.prisma.equipment.count({ where }),
    ]);

    const effectiveLimit = limit ?? (total || 1);

    return {
      data: data.map((producao) => this.normalizarProducao(producao)),
      total,
      page,
      limit: limit ?? total,
      totalPages: Math.max(1, Math.ceil(total / effectiveLimit)),
    };
  }

  async findOne(id: string) {
    const producao = await this.prisma.equipment.findUnique({
      where: {
        id,
        ativo: true,
      },
      include: {
        loteProducao: {
          include: {
            tipoEquipamento: true,
          },
        },
        itensSeriados: true,
        observacoes: {
          orderBy: {
            criadoEm: 'desc',
          },
        },
        registrosInspecaoMontagem: {
          orderBy: {
            ordem: 'asc',
          },
        },
        historicoAlteracoes: true,
        historicoEquipamentoRegistros: {
          orderBy: {
            data: 'desc',
          },
        },
      },
    });
    if (!producao) {
      throw new NotFoundException('Produção não encontrada');
    }
    return this.normalizarProducao(producao);
  }

  async findByNumeroOrdem(numeroOrdem: number) {
    const producao = await this.prisma.equipment.findUnique({
      where: { numeroOrdem },
      include: {
        loteProducao: {
          include: {
            tipoEquipamento: true,
          },
        },
        itensSeriados: true,
        observacoes: {
          orderBy: {
            criadoEm: 'desc',
          },
        },
        registrosInspecaoMontagem: {
          orderBy: {
            ordem: 'asc',
          },
        },
      },
    });
    if (!producao) {
      throw new NotFoundException('Produção não encontrada');
    }
    return this.normalizarProducao(producao);
  }

  async update(id: string, data: UpdateProducaoDto, user?: any) {
    if (user?.cSafety) {
      throw new ForbiddenException(
        'Perfil C-Safety não pode editar ordens de produção.',
      );
    }
    const producaoAtual = await this.findOne(id);
    const tipoEquipamentoIdFinal =
      data.tipoEquipamentoId ??
      producaoAtual.loteProducao?.tipoEquipamentoId ??
      undefined;

    let tipoEquipamentoNome: string | null = null;

    if (tipoEquipamentoIdFinal) {
      const tipoEquipamento = await this.prisma.tipoEquipamento.findUnique({
        where: { id: tipoEquipamentoIdFinal },
      });

      if (!tipoEquipamento) {
        throw new NotFoundException('Tipo de equipamento não encontrado');
      }

      tipoEquipamentoNome = tipoEquipamento.nome;
    }

    const descricaoComplementoAtual =
      producaoAtual.loteProducao?.descricao && tipoEquipamentoNome
        ? producaoAtual.loteProducao.descricao
            .replace(tipoEquipamentoNome, '')
            .trim()
        : '';

    const descricaoComplementoFinal =
      data.descricaoComplemento ?? descricaoComplementoAtual;

    const alteradoPor = user?.nome || user?.email || user?.username || null;
    const responsavelServicoFinal =
      data.responsavelServico !== undefined
        ? data.responsavelServico
        : undefined;
    const statusAtual = producaoAtual.loteProducao?.statusProducao;
    const statusMudou =
      data.statusProducao !== undefined && data.statusProducao !== statusAtual;
    const statusFinal = data.statusProducao ?? statusAtual;

    if (
      statusFinal === PrismaStatusProducao.CONCLUIDA &&
      (statusMudou || data.statusProducao === PrismaStatusProducao.CONCLUIDA)
    ) {
      const emailUsuario = user?.email?.toLowerCase().trim();
      if (emailUsuario !== 'douglas.alves@ambipar.com') {
        throw new BadRequestException(
          'Você não tem autorização para concluir o status.',
        );
      }
    }

    const responsavelRevisaoFinal =
      statusFinal === PrismaStatusProducao.CONCLUIDA
        ? 'Douglas Moreira Alves'
        : data.responsavelRevisao !== undefined
          ? data.responsavelRevisao
          : producaoAtual.responsavelRevisao;

    if (statusAtual === PrismaStatusProducao.CONCLUIDA) {
      throw new BadRequestException(
        'Producao concluida nao pode ser alterada.',
      );
    }

    const possuiDadosInspecao =
      data.inspecaoMontagem !== undefined ||
      data.procedimentoTestes !== undefined;
    if (
      possuiDadosInspecao &&
      statusAtual !== PrismaStatusProducao.EM_ANDAMENTO &&
      data.statusProducao !== PrismaStatusProducao.EM_ANDAMENTO
    ) {
      throw new BadRequestException(
        'A inspecao de montagem so pode ser preenchida enquanto a producao estiver com status Em andamento.',
      );
    }

    const dataFoiAlterada = (
      campo: 'dataInicio' | 'dataTermino',
      valor: string | undefined,
    ) => {
      if (!valor) {
        return false;
      }

      return !this.mesmaData(
        producaoAtual.loteProducao?.[campo],
        this.parseDateInput(valor),
      );
    };

    if (
      !statusMudou &&
      (dataFoiAlterada('dataInicio', data.dataInicio) ||
        dataFoiAlterada('dataTermino', data.dataTermino))
    ) {
      throw new BadRequestException(
        'Datas da producao so podem ser alteradas pela mudanca de status.',
      );
    }

    const dataInicioPorStatus =
      statusMudou &&
      (data.statusProducao === PrismaStatusProducao.EM_ANDAMENTO ||
        data.statusProducao === PrismaStatusProducao.OPERACIONAL) &&
      !producaoAtual.loteProducao?.dataInicio
        ? new Date()
        : undefined;
    const dataTerminoPorStatus =
      statusMudou && data.statusProducao === PrismaStatusProducao.CONCLUIDA
        ? new Date()
        : undefined;

    const historicoParaCriar: {
      campo: string;
      valorAnterior: string | null;
      valorNovo: string | null;
      alteradoPor: string | null;
    }[] = [];

    const previsaoTermino = this.obterPrevisaoTermino(data);

    const camposMonitorados = {
      tipoEquipamentoId: data.tipoEquipamentoId,
      modelo: data.modelo,
      descricao: data.descricaoComplemento,
      statusProducao: data.statusProducao,
      dataSolicitacao: data.dataSolicitacao
        ? this.parseDateInput(data.dataSolicitacao)
        : undefined,
      dataNecessidade: data.dataNecessidade
        ? this.parseDateInput(data.dataNecessidade)
        : undefined,
      solicitante: data.solicitante,
      dataInicio: dataInicioPorStatus,
      dataParalisacao: data.dataParalisacao
        ? this.parseDateInput(data.dataParalisacao)
        : undefined,
      previsaoTermino: previsaoTermino
        ? this.parseDateInput(previsaoTermino)
        : undefined,
      dataTermino: dataTerminoPorStatus,
      validade:
        data.validade !== undefined ? this.parseDateInput(data.validade) : undefined,
      listaPecas: data.listaPecas,
      sequenciaMontagem: data.sequencialMontagem,
      inspecaoMontagem: data.inspecaoMontagem,
      historicoEquipamento: data.historicoEquipamento,
      procedimentoTesteInspecaoMontagem: data.procedimentoTestes,
      responsavelServico: responsavelServicoFinal,
      responsavelRevisao: responsavelRevisaoFinal,
    };

    for (const [campo, novoValor] of Object.entries(camposMonitorados)) {
      if (novoValor === undefined) continue;

      const valorAnterior =
        campo === 'descricao'
          ? producaoAtual.loteProducao?.descricao
          : campo in (producaoAtual.loteProducao ?? {})
            ? (producaoAtual.loteProducao as any)[campo]
            : (producaoAtual as any)[campo];

      const anteriorFormatado = this.formartarValor(valorAnterior);
      const novoFormatado = this.formartarValor(novoValor);

      if (anteriorFormatado !== novoFormatado) {
        historicoParaCriar.push({
          campo,
          valorAnterior: anteriorFormatado,
          valorNovo: novoFormatado,
          alteradoPor,
        });
      }
    }

    try {
      const descricaoAtualizada = this.montarDescricao(
        tipoEquipamentoNome,
        descricaoComplementoFinal,
      );

      const producaoAtualizada = await this.prisma.$transaction(async (tx) => {
        const statusFinal: string | undefined =
          data.statusProducao ??
          (producaoAtual.loteProducao?.statusProducao as string | undefined) ??
          undefined;
        const dataParalisacaoAtual =
          producaoAtual.loteProducao?.dataParalisacao ?? null;
        let dataParalisacao: Date | null | undefined;

        if (data.dataParalisacao !== undefined) {
          dataParalisacao = data.dataParalisacao
            ? this.parseDateInput(data.dataParalisacao)
            : null;
        } else if (statusFinal === PrismaStatusProducao.PARALISADA) {
          dataParalisacao = dataParalisacaoAtual ?? new Date();
        } else if (
          producaoAtual.loteProducao?.statusProducao ===
            PrismaStatusProducao.PARALISADA &&
          statusFinal !== PrismaStatusProducao.PARALISADA
        ) {
          dataParalisacao = null;
        }

        if (historicoParaCriar.length > 0) {
          await tx.historicoProducao.createMany({
            data: historicoParaCriar.map((item) => ({
              equipmentId: id,
              campo: item.campo,
              valorAnterior: item.valorAnterior,
              valorNovo: item.valorNovo,
              alteradoPor: item.alteradoPor,
            })),
          });
        }

        await tx.loteProducao.update({
          where: { id: producaoAtual.loteProducaoId },
          data: {
            dataSolicitacao: data.dataSolicitacao
              ? this.parseDateInput(data.dataSolicitacao)
              : undefined,
            dataNecessidade: data.dataNecessidade
              ? this.parseDateInput(data.dataNecessidade)
              : undefined,
            solicitante: data.solicitante,
            dataInicio: dataInicioPorStatus,
            dataParalisacao,
            previsaoTermino: previsaoTermino
              ? this.parseDateInput(previsaoTermino)
              : undefined,
            dataTermino: dataTerminoPorStatus,
            statusProducao: data.statusProducao as
              | PrismaStatusProducao
              | undefined,
            tipoEquipamentoId: data.tipoEquipamentoId,
            modelo: data.modelo,
            descricao: descricaoAtualizada,
          },
        });

        if (
          data.modelo !== undefined &&
          data.modelo !== producaoAtual.loteProducao?.modelo
        ) {
          const outrosEquipamentos =
            (await tx.equipment.findMany({
              where: {
                loteProducaoId: producaoAtual.loteProducaoId,
                ativo: true,
                NOT: { id },
              },
              select: {
                id: true,
                numeroOrdem: true,
              },
            })) ?? [];

          for (const equipamento of outrosEquipamentos) {
            await tx.equipment.update({
              where: { id: equipamento.id },
              data: {
                numeroSerie: this.montarNumeroSerie(
                  data.modelo,
                  producaoAtual.loteProducao?.numeroLote,
                  equipamento.numeroOrdem,
                ),
              },
            });
          }
        }

        return tx.equipment.update({
          where: { id },
          data: {
            numeroSerie: this.montarNumeroSerie(
              data.modelo ?? producaoAtual.loteProducao?.modelo,
              producaoAtual.loteProducao?.numeroLote,
              producaoAtual.numeroOrdem,
            ),
            descricao: descricaoAtualizada,
            validade:
              data.validade !== undefined
                ? this.parseDateInput(data.validade)
                : undefined,
            listaPecas: data.listaPecas,
            sequenciaMontagem: data.sequencialMontagem,
            inspecaoMontagem: data.inspecaoMontagem,
            historicoEquipamento: data.historicoEquipamento,
            procedimentoTesteInspecaoMontagem: data.procedimentoTestes,
            responsavelServico: responsavelServicoFinal,
            responsavelRevisao: responsavelRevisaoFinal,
            itensSeriados:
              data.itensSeriados !== undefined
                ? {
                    deleteMany: {},
                    create: data.itensSeriados.map((item) => ({
                      descricao: item.descricao,
                    })),
                  }
                : undefined,
          },
          include: {
            loteProducao: {
              include: {
                tipoEquipamento: true,
              },
            },
            itensSeriados: true,
            observacoes: {
              orderBy: {
                criadoEm: 'desc',
              },
            },
            registrosInspecaoMontagem: {
              orderBy: {
                ordem: 'asc',
              },
            },
          },
        });
      });

      return this.normalizarProducao(producaoAtualizada);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Número de ordem já existe');
      }
      throw error;
    }
  }

  async addObservacao(id: string, data: CreateObservacaoDto) {
    await this.findOne(id);

    return this.prisma.observacaoProducao.create({
      data: {
        producaoId: id,
        descricao: data.descricao,
        responsavel: data.responsavel,
      },
    });
  }

  async listObservacoes(id: string) {
    await this.findOne(id);

    return this.prisma.observacaoProducao.findMany({
      where: {
        producaoId: id,
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async updateTag(id: string, data: UpdateTagDto, user?: AuthenticatedUser) {
    const equipment = await this.findOne(id);

    const isMaster = user && (isAdminUser(user) || Boolean(user.verificado));

    if (!isMaster && equipment.loteProducao?.statusProducao !== 'CONCLUIDA') {
      throw new BadRequestException(
        'A TAG só pode ser cadastrada quando a produção estiver concluida',
      );
    }

    const tagNormalizada = normalizarTag(data.tag);
    if (!tagNormalizada) {
      throw new BadRequestException('A TAG informada é inválida.');
    }

    const existenteComTag = await this.prisma.equipment.findFirst({
      where: {
        tag: tagNormalizada,
        NOT: {
          id,
        },
      },
    });

    if (existenteComTag) {
      throw new ConflictException(
        'Esta TAG já cadastrada em outro equipamento',
      );
    }

    const equipamentoAtulizado = await this.prisma.equipment.update({
      where: { id },
      data: {
        tag: tagNormalizada,
      },
      include: {
        loteProducao: {
          include: {
            tipoEquipamento: true,
          },
        },
        itensSeriados: true,
        observacoes: {
          orderBy: {
            criadoEm: 'desc',
          },
        },
        registrosInspecaoMontagem: {
          orderBy: {
            ordem: 'asc',
          },
        },
      },
    });

    return this.normalizarProducao(equipamentoAtulizado);
  }

  async listRegistrosInspecaoMontagem(id: string) {
    await this.findOne(id);

    return this.prisma.registroInspecaoMontagem.findMany({
      where: {
        equipmentId: id,
      },
      orderBy: {
        ordem: 'asc',
      },
    });
  }

  async updateRegistroInspecaoMontagem(
    equipmentId: string,
    ordem: number,
    data: UpdateRegistroInspecaoDto,
  ) {
    const producao = await this.findOne(equipmentId);
    const statusProducao =
      producao.statusProducao ?? producao.loteProducao?.statusProducao;

    if (statusProducao === PrismaStatusProducao.CONCLUIDA) {
      throw new BadRequestException(
        'Producao concluida nao pode ter sua inspecao alterada.',
      );
    }

    if (statusProducao !== PrismaStatusProducao.EM_ANDAMENTO) {
      throw new BadRequestException(
        'A inspecao de montagem so pode ser preenchida enquanto a producao estiver com status Em andamento.',
      );
    }

    // Use upsert so PATCH succeeds even when the registro does not exist yet
    return this.prisma.registroInspecaoMontagem.upsert({
      where: {
        equipmentId_ordem: {
          equipmentId,
          ordem,
        },
      },
      create: {
        equipmentId,
        ordem,
        valorObservado: data.valorObservado ?? undefined,
        instrumentoMedicao: data.instrumentoMedicao ?? undefined,
        conformidades: data.conformidades ?? undefined,
      },
      update: {
        valorObservado: data.valorObservado,
        instrumentoMedicao: data.instrumentoMedicao,
        conformidades: data.conformidades,
      },
    });
  }

  async listHistorico(id: string) {
    await this.findOne(id);
    return this.prisma.historicoProducao.findMany({
      where: {
        equipmentId: id,
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async listHistoricoEquipamento(id: string) {
    await this.findOne(id);

    return this.prisma.historicoEquipamentoRegistro.findMany({
      where: {
        equipmentId: id,
      },
      orderBy: {
        data: 'desc',
      },
    });
  }

  async addHistoricoEquipamento(
    id: string,
    data: CreateHistoricoEquipamentoDto,
  ) {
    await this.findOne(id);
    const dataHistorico = this.parseDateInput(data.data);

    if (!dataHistorico) {
      throw new BadRequestException('Data do histórico é obrigatória.');
    }

    return this.prisma.historicoEquipamentoRegistro.create({
      data: {
        equipmentId: id,
        data: dataHistorico,
        historico: data.historico,
        assinatura: data.assinatura,
      },
    });
  }

  async exportExcel(filters: FilterProducaoDto) {
    const where = this.montarWhere(filters);

    const { sortBy, sortOrder } = this.resolverOrdenacao(filters);

    const producoes = await this.prisma.equipment.findMany({
      where,
      include: {
        loteProducao: {
          include: {
            tipoEquipamento: true,
          },
        },
        itensSeriados: true,
      },
      orderBy: {
        [sortBy]: sortOrder,
      },
    });

    const dados = producoes.map((producao) =>
      this.adicionarDiasProducao({
        ...producao,
        modelo: producao.loteProducao?.modelo,
        descricao: producao.loteProducao?.descricao,
        solicitante: producao.loteProducao?.solicitante,
        dataSolicitacao: producao.loteProducao?.dataSolicitacao,
        dataInicio: producao.loteProducao?.dataInicio,
        previsaoTermino: producao.loteProducao?.previsaoTermino,
        dataTermino: producao.loteProducao?.dataTermino,
        statusProducao: producao.loteProducao?.statusProducao,
      }),
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Produções');

    worksheet.columns = [
      { header: 'Número da Ordem', key: 'numeroOrdem', width: 18 },
      { header: 'Número de Série', key: 'numeroSerie', width: 26 },
      { header: 'Tipo de Equipamento', key: 'tipoEquipamentoNome', width: 26 },
      { header: 'Modelo', key: 'modelo', width: 24 },
      { header: 'Descrição', key: 'descricao', width: 36 },
      { header: 'Solicitante', key: 'solicitante', width: 24 },
      { header: 'Data de Solicitação', key: 'dataSolicitacao', width: 22 },
      { header: 'Dias de Solicitação', key: 'diasSolicitacao', width: 22 },
      { header: 'Data de Início', key: 'dataInicio', width: 18 },
      { header: 'Previsão de Término', key: 'previsaoTermino', width: 22 },
      { header: 'Data de Término', key: 'dataTermino', width: 18 },
      { header: 'Dias de Produção', key: 'diasProducao', width: 20 },
      { header: 'Status da Produção', key: 'statusProducao', width: 22 },
      { header: 'Situação do Prazo', key: 'situacaoPrazo', width: 22 },
      { header: 'Resultado do Prazo', key: 'resultadoPrazo', width: 26 },
      { header: 'TAG', key: 'tag', width: 18 },
      { header: 'Lista de Peças', key: 'listaPecas', width: 18 },
      { header: 'Sequência de Montagem', key: 'sequenciaMontagem', width: 24 },
      { header: 'Inspeção de Montagem', key: 'inspecaoMontagem', width: 24 },
      {
        header: 'Histórico do Equipamento',
        key: 'historicoEquipamento',
        width: 26,
      },
      {
        header: 'Procedimento de Teste',
        key: 'procedimentoTesteInspecaoMontagem',
        width: 26,
      },
      { header: 'Itens Seriados', key: 'itensSeriados', width: 45 },
      { header: 'Criado em', key: 'criadoEm', width: 20 },
    ];

    dados.forEach((producao) => {
      worksheet.addRow({
        numeroOrdem: producao.numeroOrdem,
        numeroSerie: producao.numeroSerie,
        tipoEquipamentoNome: producao.loteProducao?.tipoEquipamento?.nome,
        modelo: producao.loteProducao?.modelo,
        descricao: producao.loteProducao?.descricao,
        solicitante: producao.loteProducao?.solicitante,
        dataSolicitacao: producao.loteProducao?.dataSolicitacao,
        diasSolicitacao: producao.diasSolicitacao,
        dataInicio: producao.loteProducao?.dataInicio,
        previsaoTermino: producao.loteProducao?.previsaoTermino,
        dataTermino: producao.loteProducao?.dataTermino,
        diasProducao: producao.diasProducao,
        statusProducao: producao.loteProducao?.statusProducao,
        situacaoPrazo: producao.situacaoPrazo,
        resultadoPrazo: producao.resultadoPrazo,
        tag: producao.tag,
        listaPecas: producao.listaPecas ? 'Sim' : 'Não',
        sequenciaMontagem: producao.sequenciaMontagem ? 'Sim' : 'Não',
        inspecaoMontagem: producao.inspecaoMontagem ? 'Sim' : 'Não',
        historicoEquipamento: producao.historicoEquipamento ? 'Sim' : 'Não',
        procedimentoTesteInspecaoMontagem:
          producao.procedimentoTesteInspecaoMontagem ? 'Sim' : 'Não',
        itensSeriados: producao.itensSeriados
          ?.map((item) => item.descricao)
          .join(' | '),
        criadoEm: producao.criadoEm,
      });
    });

    worksheet.getRow(1).font = {
      bold: true,
    };

    worksheet.getRow(1).alignment = {
      vertical: 'middle',
      horizontal: 'center',
    };

    worksheet.getRow(1).height = 22;

    worksheet.eachRow((row) => {
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };

        cell.alignment = {
          vertical: 'middle',
          wrapText: true,
        };
      });
    });

    worksheet.getColumn('dataSolicitacao').numFmt = 'dd/mm/yyyy';
    worksheet.getColumn('dataInicio').numFmt = 'dd/mm/yyyy';
    worksheet.getColumn('previsaoTermino').numFmt = 'dd/mm/yyyy';
    worksheet.getColumn('dataTermino').numFmt = 'dd/mm/yyyy';
    worksheet.getColumn('criadoEm').numFmt = 'dd/mm/yyyy hh:mm';

    worksheet.autoFilter = {
      from: 'A1',
      to: 'W1',
    };

    worksheet.views = [
      {
        state: 'frozen',
        ySplit: 1,
      },
    ];

    const buffer = await workbook.xlsx.writeBuffer();

    return buffer;
  }

  async remove(id: string) {
    await this.findOne(id);
    return this.prisma.equipment.update({
      where: { id },
      data: {
        ativo: false,
        excluidoEm: new Date(),
      },
    });
  }
}
