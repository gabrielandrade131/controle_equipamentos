import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import { DestinoManutencao, StatusManutencao, TipoManutencao } from '@prisma/client';

export class UpdateManutencaoDto {
  @ApiPropertyOptional({ example: 'uuid-do-tipo-equipamento' })
  @IsOptional()
  @IsString()
  tipoEquipamentoId?: string;

  @ApiPropertyOptional({ example: 'Exaustor' })
  @IsOptional()
  @IsString()
  tipoEquipamentoNome?: string;

  @ApiPropertyOptional({ example: 'Fabricante Exemplo' })
  @IsOptional()
  @IsString()
  fabricante?: string;

  @ApiPropertyOptional({
    enum: TipoManutencao,
    example: TipoManutencao.CORRETIVA,
    description: 'Tipo: CORRETIVA ou PREVENTIVA',
  })
  @IsOptional()
  @IsEnum(TipoManutencao)
  tipoManutencao?: TipoManutencao;

  @ApiPropertyOptional({ example: 'Exaustor 420 Monofasico' })
  @IsOptional()
  @IsString()
  modeloEquipamento?: string;

  @ApiPropertyOptional({ example: 'SN-000123' })
  @IsOptional()
  @IsString()
  numeroSerie?: string;

  @ApiPropertyOptional({ example: 'TAG-0001' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  tag?: string;

  @ApiPropertyOptional({ example: 'Oficina Central' })
  @IsOptional()
  @IsString()
  localManutencao?: string;

  @ApiPropertyOptional({ example: 'Manutencao manual' })
  @IsOptional()
  @IsString()
  situacaoEquipamento?: string;

  @ApiPropertyOptional({ enum: DestinoManutencao })
  @IsOptional()
  @IsEnum(DestinoManutencao)
  destino?: DestinoManutencao;

  @ApiPropertyOptional({ example: '2026-04-20' })
  @IsOptional()
  @IsDateString()
  dataRetornoBase?: string;

  @ApiPropertyOptional({
    example: 'Troca de rolamento, reaperto geral e revisão completa',
  })
  @IsOptional()
  @IsString()
  diagnostico?: string;

  @ApiPropertyOptional({ description: 'Respostas preenchidas na inspeção.' })
  @IsOptional()
  @IsObject()
  dadosInspecao?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Imagens da inspeção serializadas em JSON.' })
  @IsOptional()
  @IsString()
  imagensAnexadas?: string;

  @ApiPropertyOptional({ example: 'Joao da Silva' })
  @IsOptional()
  @IsString()
  responsavelManutencao?: string;

  @ApiPropertyOptional({ example: 'Maria Souza' })
  @IsOptional()
  @IsString()
  responsavelRevisao?: string;

  @ApiPropertyOptional({
    enum: StatusManutencao,
    example: StatusManutencao.EM_MANUTENCAO,
    description: 'Status: PENDENTE, PARALISADA, EM_MANUTENCAO, OPERACIONAL, CONCLUIDA, EM_QUARENTENA, CANCELADA',
  })
  @IsOptional()
  @IsEnum(StatusManutencao)
  statusManutencao?: StatusManutencao;

  @ApiPropertyOptional({
    example: true,
    description:
      'Resultado da avaliacao final: true para conforme, false para nao conforme',
  })
  @IsOptional()
  @IsBoolean()
  avaliacaoFinalConforme?: boolean;

  @ApiPropertyOptional({ example: '2026-04-20' })
  @IsOptional()
  @IsDateString()
  dataInicio?: string;

  @ApiPropertyOptional({ example: '2026-05-10' })
  @IsOptional()
  @IsDateString()
  previsaoTermino?: string;

  @ApiPropertyOptional({ example: '2026-05-05' })
  @IsOptional()
  @IsDateString()
  dataParalisacao?: string;

  @ApiPropertyOptional({ example: '2026-04-25' })
  @IsOptional()
  @IsDateString()
  dataTermino?: string;

  @ApiPropertyOptional({
    example: '2026-12-31',
    description:
      'Nova validade do equipamento após a manutenção. Deve considerar a peça que vence primeiro.',
  })
  @IsOptional()
  @IsDateString()
  validade?: string;
}
