import { IsOptional, IsString } from 'class-validator';

export class CreateUserOwnerRelationDto {
  @IsString()
  userId!: string;

  @IsString()
  ownerType!: string;

  @IsString()
  ownerObjectCode!: string;

  @IsString()
  ownerObjectName!: string;

  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  effectiveTo?: string;
}