import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StatusProducao } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  ArrayMinSize,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { CreateEquipamentoLoteDto } from './create-equipamento-lote.dto';

export class CreateLoteProducaoDto {
  @ApiPropertyOptional({ example: 'uuid-do-tipo-equipamento' })
  @IsOptional()
  @IsString()
  tipoEquipamentoId?: string;

  @ApiProperty({ example: 'CSEX420ACM' })
  @IsString()
  modelo: string;

  @ApiPropertyOptional({ example: 'Exaustor 420 Monofásico' })
  @IsOptional()
  @IsString()
  descricao?: string;

  @ApiPropertyOptional({ example: 'Joao Silva' })
  @IsOptional()
  @IsString()
  solicitante?: string;

  @ApiProperty({ example: 20 })
  @IsInt()
  @Min(1)
  quantidade: number;

  @ApiProperty({
    type: [CreateEquipamentoLoteDto],
    description: 'Identificadores individuais dos equipamentos do lote',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateEquipamentoLoteDto)
  equipamentos: CreateEquipamentoLoteDto[];

  @ApiPropertyOptional({ example: '2026-05-01' })
  @IsOptional()
  @IsDateString()
  dataSolicitacao?: string;

  @ApiPropertyOptional({ example: '2026-05-02' })
  @IsOptional()
  @IsDateString()
  dataInicio?: string;

  @ApiPropertyOptional({ example: '2026-05-03' })
  @IsOptional()
  @IsDateString()
  dataNecessidade?: string;

  @ApiPropertyOptional({ example: '2026-05-03' })
  @IsOptional()
  @IsDateString()
  previsaoTermino?: string;

  @ApiPropertyOptional({ example: '2026-05-10' })
  @IsOptional()
  @IsDateString()
  dataTermino?: string;

  @ApiPropertyOptional({ example: '2026-05-06' })
  @IsOptional()
  @IsDateString()
  dataParalisacao?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  validade?: string;

  @ApiPropertyOptional({
    example: StatusProducao.PROGRAMADA,
    enum: StatusProducao,
  })
  @IsOptional()
  @IsEnum(StatusProducao)
  statusProducao?: StatusProducao;
}
