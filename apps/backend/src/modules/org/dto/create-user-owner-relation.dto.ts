import { IsOptional, IsString } from 'class-validator';

export class CreateUserOwnerRelationDto {
  @IsString()
  userId!: string;

  @IsString()
  ownerType!: string;

  @IsOptional()
  @IsString()
  ownerObjectCode?: string;

  @IsOptional()
  @IsString()
  ownerObjectName?: string;

  @IsOptional()
  @IsString()
  ownerCode?: string;

  @IsOptional()
  @IsString()
  ownerName?: string;

  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  effectiveTo?: string;

  @IsOptional()
  @IsString()
  validFrom?: string;

  @IsOptional()
  @IsString()
  validTo?: string;
}
