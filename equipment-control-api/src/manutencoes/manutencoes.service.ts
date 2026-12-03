import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import {
  OrigemManutencao,
  Prisma,
  StatusManutencao,
  TipoManutencao,
} from '@prisma/client';
import { CreateManutencaoSynchroDto } from './dto/create-manutencao-synchro.dto';
import { CreateManutencaoDto } from './dto/create-manutencao.dto';
import { UpdateManutencaoDto } from './dto/update-manutencao.dto';
import { FilterManutencaoDto } from './dto/filter-manutencao.dto';
import * as ExcelJS from 'exceljs';

type UsuarioHistorico = {
  nome?: string | null;
  email?: string | null;
  username?: string | null;
} | null;

@Injectable()
export class ManutencoesService {
  constructor(private readonly prisma: PrismaService) {}

  private readonly manutencaoInclude = {
    tipoEquipamento: true,
    anexosPdf: {
      orderBy: {
        criadoEm: 'desc' as const,
      },
    },
    historicoAlteracoes: {
      orderBy: {
        criadoEm: 'desc' as const,
      },
    },
  };

  // Fotos são armazenadas em base64 e podem ter dezenas de MB. A lista precisa
  // apenas dos metadados; o registro completo é buscado ao selecioná-lo.
  private readonly manutencaoResumoSelect = {
    id: true,
    numeroOrdemManutencao: true,
    synchroId: true,
    origem: true,
    tipoEquipamentoId: true,
    tipoEquipamentoNome: true,
    fabricante: true,
    tipoManutencao: true,
    modeloEquipamento: true,
    numeroSerie: true,
    tag: true,
    localManutencao: true,
    situacaoEquipamento: true,
    destino: true,
    dataRetornoBase: true,
    dataInicio: true,
    dataParalisacao: true,
    previsaoTermino: true,
    dataTermino: true,
    statusManutencao: true,
    avaliacaoFinalConforme: true,
    anexoPdf: true,
    diagnostico: true,
    dadosInspecao: true,
    responsavelManutencao: true,
    responsavelRevisao: true,
    criadoEm: true,
    atualizadoEm: true,
    ativo: true,
    excluidoEm: true,
    tipoEquipamento: true,
  } satisfies Prisma.ManutencaoSelect;

  private normalizarTexto(value?: string | null): string | null {
    const texto = String(value ?? '').trim();
    return texto.length > 0 ? texto : null;
  }

  private normalizarTag(value?: string | null): string | null {
    const texto = String(value ?? '').trim().toUpperCase();
    return texto.length > 0 ? texto : null;
  }

  private normalizarData(data?: string | Date | null): Date | null {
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

  private mesmaData(a?: Date | null, b?: Date | null): boolean {
    if (!a && !b) {
      return true;
    }

    if (!a || !b) {
      return false;
    }

    return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
  }

  private ehSituacaoRetornoBase(value?: string | null): boolean {
    const situacao = String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

    return [
      'retornou_base',
      'retornou para base',
      'retornou para a base',
    ].includes(situacao);
  }

  private formatarValor(value: unknown): string | null {
    if (value === null || value === undefined) {
      return null;
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    return String(value);
  }

  private resumirImagensHistorico(value: string | null): string | null {
    if (!value) {
      return null;
    }

    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return `${parsed.length} foto(s)`;
      }
    } catch {
      // Fallback para texto caso não seja um JSON válido
    }

    return value.length > 500 ? `${value.slice(0, 100)}...` : value;
  }

  private async adicionarValidadeEquipamento<T extends { tag?: string | null }>(
    manutencao: T,
  ) {
    const tag = this.normalizarTag(manutencao.tag);

    if (!tag) {
      return {
        ...manutencao,
        validadeEquipamento: null,
      };
    }

    const equipamento = await this.prisma.equipment.findFirst({
      where: {
        tag: {
          equals: tag,
          mode: 'insensitive',
        },
        ativo: true,
      },
      select: {
        validade: true,
      },
    });

    return {
      ...manutencao,
      validadeEquipamento: equipamento?.validade ?? null,
    };
  }

  private async atualizarValidadeEquipamentoPorTag(
    tag?: string | null,
    validade?: string,
    alteradoPor?: string | null,
  ) {
    if (validade === undefined) {
      return;
    }

    const tagNormalizada = this.normalizarTag(tag);

    if (!tagNormalizada) {
      return;
    }

    const equipamento = await this.prisma.equipment.findFirst({
      where: {
        tag: {
          equals: tagNormalizada,
          mode: 'insensitive',
        },
        ativo: true,
      },
      select: {
        id: true,
        validade: true,
      },
    });

    if (!equipamento) {
      return;
    }

    const novaValidade = this.normalizarData(validade);

    if (this.mesmaData(equipamento.validade, novaValidade)) {
      return;
    }

    await this.prisma.$transaction([
      this.prisma.equipment.update({
        where: {
          id: equipamento.id,
        },
        data: {
          validade: novaValidade,
        },
      }),
      this.prisma.historicoProducao.create({
        data: {
          equipmentId: equipamento.id,
          campo: 'validade',
          valorAnterior: this.formatarValor(equipamento.validade),
          valorNovo: this.formatarValor(novaValidade),
          alteradoPor,
        },
      }),
    ]);
  }

  private calcularDias(
    dataInicio?: Date | null,
    dataTermino?: Date | null,
  ): number | null {
    if (!dataInicio) {
      return null;
    }

    const inicio = new Date(dataInicio);
    const fim = dataTermino ? new Date(dataTermino) : new Date();

    inicio.setHours(0, 0, 0, 0);
    fim.setHours(0, 0, 0, 0);

    const diffMs = fim.getTime() - inicio.getTime();
    const dias = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    return dias >= 1 ? dias : 1;
  }

  private adicionarDiasManutencao<
    T extends {
      dataRetornoBase?: Date | null;
      dataInicio?: Date | null;
      dataParalisacao?: Date | null;
      dataTermino?: Date | null;
      statusManutencao?: string | null;
    },
  >(manutencao: T) {
    const deveCalcular =
      manutencao.statusManutencao === 'EM_MANUTENCAO' ||
      manutencao.statusManutencao === 'OPERACIONAL' ||
      manutencao.statusManutencao === 'CONCLUIDA';
    const deveCalcularParalisacao =
      manutencao.statusManutencao === 'PARALISADA';
    const deveCalcularEspera =
      Boolean(manutencao.dataRetornoBase) &&
      (manutencao.statusManutencao === 'PENDENTE' ||
        Boolean(manutencao.dataInicio));

    return {
      ...manutencao,
      diasEsperaManutencao: deveCalcularEspera
        ? this.calcularDias(
            manutencao.dataRetornoBase ?? null,
            manutencao.dataInicio ?? null,
          )
        : null,
      diasManutencao: deveCalcular
        ? this.calcularDias(
            manutencao.dataInicio ?? null,
            manutencao.dataTermino ?? null,
          )
        : null,
      diasParalisacao: deveCalcularParalisacao
        ? this.calcularDias(
            manutencao.dataParalisacao ?? null,
            manutencao.dataTermino ?? null,
          )
        : null,
    };
  }

  private resolverDataParalisacao(
    statusAtual?: string | null,
    statusNovo?: StatusManutencao | null,
    dataParalisacaoAtual?: Date | null,
    dataParalisacaoInformada?: string | null,
  ): Date | null | undefined {
    if (dataParalisacaoInformada !== undefined) {
      return dataParalisacaoInformada
        ? this.normalizarData(dataParalisacaoInformada)
        : null;
    }

    const statusFinal = statusNovo ?? statusAtual ?? null;

    if (statusFinal === StatusManutencao.PARALISADA) {
      return dataParalisacaoAtual ?? new Date();
    }

    if (
      statusAtual === StatusManutencao.PARALISADA &&
      statusFinal !== StatusManutencao.PARALISADA
    ) {
      return null;
    }

    return undefined;
  }

  private montarWhere(
    filters: FilterManutencaoDto,
  ): Prisma.ManutencaoWhereInput {
    const where: Prisma.ManutencaoWhereInput = {
      ativo: true,
    };

    if (filters.numeroOrdemManutencao) {
      where.numeroOrdemManutencao = filters.numeroOrdemManutencao;
    }

    if (filters.statusManutencao) {
      where.statusManutencao = filters.statusManutencao;
    }

    if (filters.tag) {
      where.tag = {
        contains: filters.tag.trim().toUpperCase(),
        mode: 'insensitive',
      };
    }

    if (filters.tipoEquipamentoNome) {
      where.tipoEquipamentoNome = {
        contains: filters.tipoEquipamentoNome,
        mode: 'insensitive',
      };
    }

    return where;
  }

  private async resolverTipoEquipamento(
    tipoEquipamentoId?: string | null,
    tipoEquipamentoNome?: string | null,
  ) {
    if (!tipoEquipamentoId) {
      return {
        tipoEquipamentoId: null,
        tipoEquipamentoNome: this.normalizarTexto(tipoEquipamentoNome),
      };
    }

    const tipoEquipamento = await this.prisma.tipoEquipamento.findFirst({
      where: {
        id: tipoEquipamentoId,
        ativo: true,
      },
    });

    if (!tipoEquipamento) {
      throw new NotFoundException('Tipo de equipamento não encontrado.');
    }

    return {
      tipoEquipamentoId: tipoEquipamento.id,
      tipoEquipamentoNome: tipoEquipamento.nome,
    };
  }

  private async importarUmaManutencaoSynchro(data: CreateManutencaoSynchroDto) {
    if (!this.ehSituacaoRetornoBase(data.situacaoEquipamento)) {
      throw new BadRequestException(
        'A manutenção só pode ser criada quando a situação do equipamento for "Retornou para a base" ou "retornou_base".',
      );
    }

    const synchroId = this.normalizarTexto(data.synchroId);
    const tag = this.normalizarTag(data.tag);
    const dataRetornoBase = this.normalizarData(data.dataRetornoBase);

    const manutencaoPorSynchroId = synchroId
      ? await this.prisma.manutencao.findUnique({
          where: { synchroId },
        })
      : null;

    if (manutencaoPorSynchroId) {
      const atualizada = await this.prisma.manutencao.update({
        where: { id: manutencaoPorSynchroId.id },
        data: {
          ativo: true,
          excluidoEm: null,
          tipoEquipamentoNome: data.tipoEquipamentoNome,
          modeloEquipamento:
        data.modeloEquipamento !== undefined
          ? this.normalizarTexto(data.modeloEquipamento)
          : undefined,
          tag,
          situacaoEquipamento: data.situacaoEquipamento,
          dataRetornoBase,
        },
      });

      return {
        action: manutencaoPorSynchroId.ativo ? 'updated' : 'reactivated',
        manutencao: atualizada,
      } as const;
    }

    const candidatos = tag
      ? await this.prisma.manutencao.findMany({
          where: {
            origem: OrigemManutencao.SYNCHRO,
            synchroId: null,
            tag,
          },
          orderBy: {
            criadoEm: 'desc',
          },
        })
      : [];

    const manutencaoExistente = candidatos.find(
      (item) =>
        this.normalizarTag(item.tag) === tag &&
        this.mesmaData(item.dataRetornoBase, dataRetornoBase),
    );

    if (manutencaoExistente) {
      const atualizada = await this.prisma.manutencao.update({
        where: { id: manutencaoExistente.id },
        data: {
          ativo: true,
          excluidoEm: null,
          synchroId,
          tipoEquipamentoNome: data.tipoEquipamentoNome,
          modeloEquipamento:
        data.modeloEquipamento !== undefined
          ? this.normalizarTexto(data.modeloEquipamento)
          : undefined,
          tag,
          situacaoEquipamento: data.situacaoEquipamento,
          dataRetornoBase,
        },
      });

      return {
        action: manutencaoExistente.ativo ? 'updated' : 'reactivated',
        manutencao: atualizada,
      } as const;
    }

    const condicoesDuplicidade: Prisma.ManutencaoWhereInput[] = [];

    if (tag) {
      condicoesDuplicidade.push({ tag });
    }

    const manutencaoAberta =
      condicoesDuplicidade.length > 0
        ? await this.prisma.manutencao.findFirst({
            where: {
              OR: condicoesDuplicidade,
              ativo: true,
              statusManutencao: {
                in: [
                  StatusManutencao.EM_QUARENTENA,
                  StatusManutencao.PENDENTE,
                  StatusManutencao.EM_MANUTENCAO,
                  StatusManutencao.OPERACIONAL,
                  StatusManutencao.PARALISADA,
                ],
              },
            },
            orderBy: {
              criadoEm: 'desc',
            },
          })
        : null;

    if (manutencaoAberta) {
      throw new ConflictException(
        'Já existe uma manutenção aberta para este equipamento.',
      );
    }

    const criada = await this.prisma.manutencao.create({
      data: {
        synchroId,
        origem: OrigemManutencao.SYNCHRO,
        tipoEquipamentoNome: data.tipoEquipamentoNome,
        modeloEquipamento:
        data.modeloEquipamento !== undefined
          ? this.normalizarTexto(data.modeloEquipamento)
          : undefined,
        tag,
        situacaoEquipamento: data.situacaoEquipamento,
        dataRetornoBase,
        statusManutencao: StatusManutencao.EM_QUARENTENA,
      },
    });

    return {
      action: 'created',
      manutencao: criada,
    } as const;
  }

  async createFromSynchro(data: CreateManutencaoSynchroDto) {
    const resultado = await this.importarUmaManutencaoSynchro(data);
    return resultado.manutencao;
  }

  async createBulkFromSynchro(items: CreateManutencaoSynchroDto[]) {
    const results: Array<{
      index: number;
      action: 'created' | 'updated' | 'reactivated' | 'error';
      id?: string;
      synchroId?: string | null;
      numeroOrdemManutencao?: number | null;
      tag?: string | null;
      message?: string;
    }> = [];

    for (const [index, item] of items.entries()) {
      try {
        const resultado = await this.importarUmaManutencaoSynchro(item);

        results.push({
          index,
          action: resultado.action,
          id: resultado.manutencao.id,
          synchroId: resultado.manutencao.synchroId,
          numeroOrdemManutencao: resultado.manutencao.numeroOrdemManutencao,
          tag: resultado.manutencao.tag,
        });
      } catch (error) {
        results.push({
          index,
          action: 'error',
          synchroId: item.synchroId ?? null,
          numeroOrdemManutencao: null,
          tag: item.tag ?? null,
          message:
            error instanceof Error
              ? error.message
              : 'Falha ao importar manutenção.',
        });
      }
    }

    return {
      total: items.length,
      created: results.filter((item) => item.action === 'created').length,
      updated: results.filter((item) => item.action === 'updated').length,
      reactivated: results.filter((item) => item.action === 'reactivated')
        .length,
      errors: results.filter((item) => item.action === 'error').length,
      results,
    };
  }

  async create(data: CreateManutencaoDto, user?: UsuarioHistorico) {
    const tipoEquipamento = await this.resolverTipoEquipamento(
      data.tipoEquipamentoId,
      data.tipoEquipamentoNome,
    );

    if (data.statusManutencao === StatusManutencao.CONCLUIDA) {
      throw new BadRequestException(
        'Uma nova manutenção não pode ser criada diretamente como concluída. A inspeção deve ser realizada no status Em manutenção.',
      );
    }

    if (data.statusManutencao === StatusManutencao.CANCELADA) {
      const emailUsuario = user?.email?.toLowerCase().trim();
      if (emailUsuario !== 'douglas.alves@ambipar.com') {
        throw new BadRequestException(
          'Você não tem autorização para cancelar a manutenção.',
        );
      }
    }

    const manutencao = await this.prisma.manutencao.create({
      data: {
        origem: OrigemManutencao.MANUAL,
        tipoEquipamentoId: tipoEquipamento.tipoEquipamentoId,
        tipoEquipamentoNome: tipoEquipamento.tipoEquipamentoNome,
        tipoManutencao: data.tipoManutencao ?? TipoManutencao.CORRETIVA,
        modeloEquipamento:
        data.modeloEquipamento !== undefined
          ? this.normalizarTexto(data.modeloEquipamento)
          : undefined,
        fabricante: data.fabricante,
        numeroSerie: data.numeroSerie,
        tag: this.normalizarTag(data.tag),
        localManutencao:
          this.normalizarTexto(data.localManutencao) ??
          this.normalizarTexto((data.dadosInspecao as any)?.localManutencao),
        situacaoEquipamento: data.situacaoEquipamento,
        destino: data.destino,
        dataRetornoBase: this.normalizarData(data.dataRetornoBase),
        dataInicio: this.normalizarData(data.dataInicio),
        dataParalisacao: this.resolverDataParalisacao(
          null,
          data.statusManutencao ?? StatusManutencao.EM_MANUTENCAO,
          null,
          data.dataParalisacao,
        ),
        previsaoTermino: this.normalizarData(data.previsaoTermino),
        dataTermino: data.dataTermino
          ? this.normalizarData(data.dataTermino)
          : null,
        diagnostico: data.diagnostico,
        dadosInspecao: data.dadosInspecao as
          | Prisma.InputJsonValue
          | undefined,
        imagensAnexadas: data.imagensAnexadas,
        responsavelManutencao: data.responsavelManutencao,
        responsavelRevisao: data.responsavelRevisao,
        statusManutencao:
          data.statusManutencao ?? StatusManutencao.EM_MANUTENCAO,
        avaliacaoFinalConforme: data.avaliacaoFinalConforme,
      },
      include: {
        tipoEquipamento: true,
        anexosPdf: {
          orderBy: { criadoEm: 'desc' },
        },
      },
    });

    await this.atualizarValidadeEquipamentoPorTag(
      manutencao.tag,
      data.validade,
      data.responsavelManutencao,
    );

    return this.adicionarValidadeEquipamento(
      this.adicionarDiasManutencao(manutencao),
    );
  }

  async findAll(filters: FilterManutencaoDto) {
    const where = this.montarWhere(filters);
    const page = filters.page ?? 1;
    const limit = filters.limit;
    const skip = limit ? (page - 1) * limit : undefined;
    const sortBy = filters.sortBy ?? 'criadoEm';
    const sortOrder = filters.sortOrder ?? 'desc';

    const data = filters.incluirImagens
      ? await this.prisma.manutencao.findMany({
        where,
        include: { tipoEquipamento: true },
        orderBy: {
          [sortBy]: sortOrder,
        },
        ...(skip !== undefined ? { skip } : {}),
        ...(limit !== undefined ? { take: limit } : {}),
      })
      : await this.prisma.manutencao.findMany({
        where,
        select: this.manutencaoResumoSelect,
        orderBy: {
          [sortBy]: sortOrder,
        },
        ...(skip !== undefined ? { skip } : {}),
        ...(limit !== undefined ? { take: limit } : {}),
      });
    const total = await this.prisma.manutencao.count({ where });

    const manutencoesComValidade = await Promise.all(
      data.map((manutencao) => {
        const itemNormalizado =
          !filters.incluirImagens &&
          manutencao.dadosInspecao &&
          typeof manutencao.dadosInspecao === 'object' &&
          !Array.isArray(manutencao.dadosInspecao) &&
          'imagensAnexadas' in manutencao.dadosInspecao
            ? {
                ...manutencao,
                dadosInspecao: Object.fromEntries(
                  Object.entries(
                    manutencao.dadosInspecao as Record<string, unknown>,
                  ).filter(([key]) => key !== 'imagensAnexadas'),
                ),
              }
            : manutencao;

        return this.adicionarValidadeEquipamento(
          this.adicionarDiasManutencao(itemNormalizado),
        );
      }),
    );

    const effectiveLimit = limit ?? (total || 1);

    return {
      data: manutencoesComValidade,
      total,
      page,
      limit: limit ?? total,
      totalPages: Math.max(1, Math.ceil(total / effectiveLimit)),
    };
  }

  async findOne(id: string) {
    const manutencao = await this.prisma.manutencao.findUnique({
      where: {
        id,
        ativo: true,
      },
      include: this.manutencaoInclude,
    });

    if (!manutencao) {
      throw new NotFoundException('Manutenção não encontrada.');
    }

    const historicoLimpo = Array.isArray(manutencao.historicoAlteracoes)
      ? manutencao.historicoAlteracoes.map((item) =>
          item.campo === 'imagensAnexadas'
            ? {
                ...item,
                valorAnterior: this.resumirImagensHistorico(item.valorAnterior),
                valorNovo: this.resumirImagensHistorico(item.valorNovo),
              }
            : item,
        )
      : manutencao.historicoAlteracoes;

    return this.adicionarValidadeEquipamento(
      this.adicionarDiasManutencao({
        ...manutencao,
        historicoAlteracoes: historicoLimpo,
      }),
    );
  }

  async criarAnexoPdf(
    manutencaoId: string,
    anexo: { nomeArquivo: string; caminhoArquivo: string },
    user?: UsuarioHistorico,
  ) {
    await this.findOne(manutencaoId);
    const alteradoPor = user?.nome || user?.email || user?.username || null;
    const anexoCriado = await this.prisma.anexoPdfManutencao.create({
      data: { manutencaoId, ...anexo },
    });

    await this.prisma.historicoManutencao.create({
      data: {
        manutencaoId,
        campo: 'anexoPdf',
        valorNovo: anexo.caminhoArquivo,
        alteradoPor,
      },
    });

    return anexoCriado;
  }

  async substituirAnexoPdf(
    manutencaoId: string,
    anexoId: string,
    anexo: { nomeArquivo: string; caminhoArquivo: string },
    user?: UsuarioHistorico,
  ) {
    const anexoAtual = await this.prisma.anexoPdfManutencao.findFirst({
      where: { id: anexoId, manutencaoId },
    });

    if (!anexoAtual) {
      throw new NotFoundException('Anexo PDF nÃ£o encontrado.');
    }

    const alteradoPor = user?.nome || user?.email || user?.username || null;
    const anexoAtualizado = await this.prisma.anexoPdfManutencao.update({
      where: { id: anexoId },
      data: anexo,
    });

    await this.prisma.historicoManutencao.create({
      data: {
        manutencaoId,
        campo: 'anexoPdf',
        valorAnterior: anexoAtual.caminhoArquivo,
        valorNovo: anexo.caminhoArquivo,
        alteradoPor,
      },
    });

    return {
      anexo: anexoAtualizado,
      caminhoArquivoAnterior: anexoAtual.caminhoArquivo,
    };
  }

  async removerAnexoPdf(
    manutencaoId: string,
    anexoId: string,
    user?: UsuarioHistorico,
  ) {
    const anexo = await this.prisma.anexoPdfManutencao.findFirst({
      where: { id: anexoId, manutencaoId },
    });

    if (!anexo) {
      throw new NotFoundException('Anexo PDF nÃ£o encontrado.');
    }

    const alteradoPor = user?.nome || user?.email || user?.username || null;
    await this.prisma.$transaction([
      this.prisma.anexoPdfManutencao.delete({ where: { id: anexoId } }),
      this.prisma.historicoManutencao.create({
        data: {
          manutencaoId,
          campo: 'anexoPdf',
          valorAnterior: anexo.caminhoArquivo,
          valorNovo: null,
          alteradoPor,
        },
      }),
    ]);

    return anexo;
  }

  async update(id: string, data: UpdateManutencaoDto, user?: UsuarioHistorico) {
    const manutencaoAtual = await this.prisma.manutencao.findUnique({
      where: { id },
    });

    if (!manutencaoAtual) {
      throw new NotFoundException('Manutenção não encontrada.');
    }

    const alteradoPor = user?.nome || user?.email || user?.username || null;
    const responsavelManutencaoFinal =
      data.responsavelManutencao !== undefined
        ? data.responsavelManutencao
        : undefined;
    const statusMudou =
      data.statusManutencao !== undefined &&
      data.statusManutencao !== manutencaoAtual.statusManutencao;
    const statusFinal =
      data.statusManutencao ?? manutencaoAtual.statusManutencao;

    if (
      statusFinal === StatusManutencao.CONCLUIDA &&
      (statusMudou || data.statusManutencao === StatusManutencao.CONCLUIDA)
    ) {
      const emailUsuario = user?.email?.toLowerCase().trim();
      if (emailUsuario !== 'douglas.alves@ambipar.com') {
        throw new BadRequestException(
          'Você não tem autorização para concluir o status.',
        );
      }
    }

    if (
      statusFinal === StatusManutencao.CANCELADA &&
      (statusMudou || data.statusManutencao === StatusManutencao.CANCELADA)
    ) {
      const emailUsuario = user?.email?.toLowerCase().trim();
      if (emailUsuario !== 'douglas.alves@ambipar.com') {
        throw new BadRequestException(
          'Você não tem autorização para cancelar a manutenção.',
        );
      }
    }

    const responsavelRevisaoFinal =
      statusFinal === StatusManutencao.CONCLUIDA
        ? 'Douglas Moreira Alves'
        : data.responsavelRevisao !== undefined
          ? data.responsavelRevisao
          : manutencaoAtual.responsavelRevisao;

    if (
      manutencaoAtual.statusManutencao === StatusManutencao.CONCLUIDA &&
      statusMudou
    ) {
      throw new BadRequestException(
        'Manutencao concluida nao pode ter o status alterado.',
      );
    }

    if (
      manutencaoAtual.statusManutencao === StatusManutencao.CANCELADA &&
      statusMudou
    ) {
      throw new BadRequestException(
        'Manutencao cancelada nao pode ter o status alterado.',
      );
    }

    const dataFoiAlterada = (
      campo: 'dataInicio' | 'dataTermino',
      valor: string | undefined,
    ) => {
      if (valor === undefined) {
        return false;
      }

      return !this.mesmaData(
        manutencaoAtual[campo],
        this.normalizarData(valor),
      );
    };

    if (
      !statusMudou &&
      (dataFoiAlterada('dataInicio', data.dataInicio) ||
        dataFoiAlterada('dataTermino', data.dataTermino))
    ) {
      throw new BadRequestException(
        'Datas da manutencao so podem ser alteradas pela mudanca de status.',
      );
    }

    const dataInicioPorStatus =
      statusMudou &&
      !manutencaoAtual.dataInicio &&
      (data.statusManutencao === StatusManutencao.EM_MANUTENCAO ||
        data.statusManutencao === StatusManutencao.OPERACIONAL)
        ? new Date()
        : undefined;
    const dataTerminoPorStatus =
      statusMudou && data.statusManutencao === StatusManutencao.CONCLUIDA
        ? new Date()
        : statusMudou &&
            manutencaoAtual.statusManutencao === StatusManutencao.CONCLUIDA &&
            data.statusManutencao !== StatusManutencao.CONCLUIDA
          ? null
          : undefined;

    if (manutencaoAtual.statusManutencao === StatusManutencao.CONCLUIDA) {
      throw new BadRequestException(
        'Manutencao concluida nao pode ser alterada.',
      );
    }

    if (manutencaoAtual.statusManutencao === StatusManutencao.CANCELADA) {
      throw new BadRequestException(
        'Manutencao cancelada nao pode ser alterada.',
      );
    }

    const temDadosInspecao =
      data.dadosInspecao !== undefined ||
      data.avaliacaoFinalConforme !== undefined ||
      data.imagensAnexadas !== undefined;

    if (
      temDadosInspecao &&
      manutencaoAtual.statusManutencao !== StatusManutencao.EM_MANUTENCAO &&
      data.statusManutencao !== StatusManutencao.EM_MANUTENCAO
    ) {
      throw new BadRequestException(
        'A inspecao so pode ser preenchida enquanto a manutencao estiver com status Em manutencao.',
      );
    }

    const tipoEquipamentoFoiInformado =
      data.tipoEquipamentoId !== undefined ||
      data.tipoEquipamentoNome !== undefined;
    const tipoEquipamento = tipoEquipamentoFoiInformado
      ? await this.resolverTipoEquipamento(
          data.tipoEquipamentoId,
          data.tipoEquipamentoNome,
        )
      : null;

    const novosDados = {
      tipoEquipamentoId: tipoEquipamentoFoiInformado
        ? tipoEquipamento?.tipoEquipamentoId
        : undefined,
      tipoEquipamentoNome: tipoEquipamentoFoiInformado
        ? tipoEquipamento?.tipoEquipamentoNome
        : undefined,
      tipoManutencao: data.tipoManutencao,
      modeloEquipamento:
        data.modeloEquipamento !== undefined
          ? this.normalizarTexto(data.modeloEquipamento)
          : undefined,
      fabricante: data.fabricante,
      numeroSerie: data.numeroSerie,
      tag:
        data.tag !== undefined ? this.normalizarTag(data.tag) : undefined,
      localManutencao:
        data.localManutencao !== undefined
          ? this.normalizarTexto(data.localManutencao)
          : (data.dadosInspecao as any)?.localManutencao !== undefined
            ? this.normalizarTexto((data.dadosInspecao as any).localManutencao)
            : undefined,
      situacaoEquipamento: data.situacaoEquipamento,
      destino: data.destino,
      dataRetornoBase:
        data.dataRetornoBase !== undefined
          ? this.normalizarData(data.dataRetornoBase)
          : undefined,
      diagnostico: data.diagnostico,
      dadosInspecao: data.dadosInspecao as
        | Prisma.InputJsonValue
        | undefined,
      imagensAnexadas: data.imagensAnexadas,
      responsavelManutencao: responsavelManutencaoFinal,
      responsavelRevisao: responsavelRevisaoFinal,
      statusManutencao: data.statusManutencao,
      avaliacaoFinalConforme: data.avaliacaoFinalConforme,
      dataInicio: dataInicioPorStatus,
      dataParalisacao: this.resolverDataParalisacao(
        manutencaoAtual.statusManutencao,
        data.statusManutencao,
        manutencaoAtual.dataParalisacao,
        data.dataParalisacao,
      ),
      previsaoTermino:
        data.previsaoTermino !== undefined
          ? this.normalizarData(data.previsaoTermino)
          : undefined,
      dataTermino: dataTerminoPorStatus,
    };

    const historicoParaCriar: {
      campo: string;
      valorAnterior: string | null;
      valorNovo: string | null;
    }[] = [];

    const camposMonitorados: Array<keyof typeof novosDados> = [
      'tipoEquipamentoId',
      'tipoEquipamentoNome',
      'tipoManutencao',
      'modeloEquipamento',
      'fabricante',
      'numeroSerie',
      'tag',
      'situacaoEquipamento',
      'destino',
      'dataRetornoBase',
      'diagnostico',
      'dadosInspecao',
      'imagensAnexadas',
      'responsavelManutencao',
      'responsavelRevisao',
      'statusManutencao',
      'avaliacaoFinalConforme',
      'dataInicio',
      'dataParalisacao',
      'previsaoTermino',
      'dataTermino',
    ];

    for (const campo of camposMonitorados) {
      const novoValor = novosDados[campo];

      if (novoValor === undefined) {
        continue;
      }

      const valorAnterior = manutencaoAtual[campo];
      const anteriorFormatado = this.formatarValor(valorAnterior);
      const novoFormatado = this.formatarValor(novoValor);

      if (anteriorFormatado !== novoFormatado) {
        historicoParaCriar.push({
          campo,
          valorAnterior:
            campo === 'imagensAnexadas'
              ? this.resumirImagensHistorico(anteriorFormatado)
              : anteriorFormatado,
          valorNovo:
            campo === 'imagensAnexadas'
              ? this.resumirImagensHistorico(novoFormatado)
              : novoFormatado,
        });
      }
    }

    const manutencaoAtualizada = await this.prisma.manutencao.update({
      where: { id },
      data: novosDados,
      include: {
        tipoEquipamento: true,
        anexosPdf: {
          orderBy: { criadoEm: 'desc' },
        },
      },
    });

    await this.atualizarValidadeEquipamentoPorTag(
      manutencaoAtualizada.tag,
      data.validade,
      alteradoPor,
    );

    if (historicoParaCriar.length > 0) {
      await this.prisma.historicoManutencao.createMany({
        data: historicoParaCriar.map((item) => ({
          manutencaoId: id,
          campo: item.campo,
          valorAnterior: item.valorAnterior,
          valorNovo: item.valorNovo,
          alteradoPor,
        })),
      });
    }

    return this.findOne(manutencaoAtualizada.id);
  }

  async exportExcel(filters: FilterManutencaoDto) {
    const where = this.montarWhere(filters);

    const sortBy = filters.sortBy ?? 'criadoEm';
    const sortOrder = filters.sortOrder ?? 'desc';

    const manutencoes = await this.prisma.manutencao.findMany({
      where,
      orderBy: {
        [sortBy]: sortOrder,
      },
    });

    const dados = manutencoes.map((manutencao) =>
      this.adicionarDiasManutencao(manutencao),
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Manutenções');

    worksheet.columns = [
      {
        header: 'Ordem de Manutenção',
        key: 'numeroOrdemManutencao',
        width: 12,
      },
      { header: 'Tipo de Equipamento', key: 'tipoEquipamentoNome', width: 24 },
      { header: 'Tipo de Manutenção', key: 'tipoManutencao', width: 22 },
      { header: 'Modelo', key: 'modeloEquipamento', width: 28 },
      { header: 'TAG', key: 'tag', width: 18 },
      {
        header: 'Situação do Equipamento',
        key: 'situacaoEquipamento',
        width: 26,
      },
      { header: 'Destino', key: 'destino', width: 16 },
      { header: 'Data de Retorno à Base', key: 'dataRetornoBase', width: 22 },
      { header: 'Data de Início', key: 'dataInicio', width: 18 },
      { header: 'Data de Paralisação', key: 'dataParalisacao', width: 18 },
      { header: 'Data de Término', key: 'dataTermino', width: 18 },
      { header: 'Dias de Manutenção', key: 'diasManutencao', width: 20 },
      { header: 'Dias de Paralisação', key: 'diasParalisacao', width: 20 },
      { header: 'Status da Manutenção', key: 'statusManutencao', width: 24 },
      { header: 'Executado por', key: 'responsavelManutencao', width: 24 },
      { header: 'Revisado por', key: 'responsavelRevisao', width: 24 },
      { header: 'Diagnóstico', key: 'diagnostico', width: 45 },
      { header: 'Origem', key: 'origem', width: 14 },
      { header: 'Criado em', key: 'criadoEm', width: 20 },
    ];

    dados.forEach((manutencao) => {
      worksheet.addRow({
        numeroOrdemManutencao: manutencao.numeroOrdemManutencao,
        tipoEquipamentoNome: manutencao.tipoEquipamentoNome,
        tipoManutencao: manutencao.tipoManutencao,
        modeloEquipamento: manutencao.modeloEquipamento,
        tag: manutencao.tag,
        situacaoEquipamento: manutencao.situacaoEquipamento,
        destino: manutencao.destino,
        dataRetornoBase: manutencao.dataRetornoBase,
        dataInicio: manutencao.dataInicio,
        dataParalisacao: manutencao.dataParalisacao,
        dataTermino: manutencao.dataTermino,
        diasManutencao: manutencao.diasManutencao,
        diasParalisacao: manutencao.diasParalisacao,
        statusManutencao: manutencao.statusManutencao,
        responsavelManutencao: manutencao.responsavelManutencao,
        responsavelRevisao: manutencao.responsavelRevisao,
        diagnostico: manutencao.diagnostico,
        origem: manutencao.origem,
        criadoEm: manutencao.criadoEm,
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
    worksheet.getColumn('dataRetornoBase').numFmt = 'dd/MM/yyyy';
    worksheet.getColumn('dataInicio').numFmt = 'dd/MM/yyyy';
    worksheet.getColumn('dataParalisacao').numFmt = 'dd/MM/yyyy';
    worksheet.getColumn('dataTermino').numFmt = 'dd/MM/yyyy';
    worksheet.getColumn('criadoEm').numFmt = 'dd/MM/yyyy HH:mm:ss';

    worksheet.autoFilter = {
      from: 'A1',
      to: 'Q1',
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

    return this.prisma.manutencao.update({
      where: { id },
      data: {
        ativo: false,
        excluidoEm: new Date(),
      },
    });
  }

  async listHistorico(id: string) {
    await this.findOne(id);

    return this.prisma.historicoManutencao.findMany({
      where: {
        manutencaoId: id,
      },
      orderBy: {
        criadoEm: 'desc',
      },
    });
  }

  async buscarRecebimentoDaManutencao(id: string) {
    const manutencao = await this.prisma.manutencao.findUnique({
      where: {
        id,
      },
    });

    if (!manutencao) {
      throw new NotFoundException('Manutenção não encontrada.');
    }

    const recebimentoEquipamento =
      await this.prisma.recebimentoEquipamento.findFirst({
        where: {
          manutencaoId: id,
        },
        include: {
          recebimento: true,
          fotos: true,
          manutencao: true,
        },
      });

    if (!recebimentoEquipamento) {
      return {
        manutencao,
        recebimento: null,
        mensagem: 'Esta manutenção não possui recebimento vinculado.',
      };
    }

    return {
      manutencao,
      recebimento: recebimentoEquipamento.recebimento,
      checklist: {
        retornouFisicamente: recebimentoEquipamento.retornouFisicamente,
        equipamentoConferido: recebimentoEquipamento.equipamentoConferido,
        possuiAvaria: recebimentoEquipamento.possuiAvaria,
        observacao: recebimentoEquipamento.observacao,
      },
      equipamentoRecebido: {
        tag: recebimentoEquipamento.tag,
        numeroSerie: recebimentoEquipamento.numeroSerie,
        tipoEquipamento: recebimentoEquipamento.tipoEquipamento,
        modelo: recebimentoEquipamento.modelo,
      },
      fotos: recebimentoEquipamento.fotos,
    };
  }
}
