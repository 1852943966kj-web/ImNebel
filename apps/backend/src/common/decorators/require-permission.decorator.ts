import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PERMISSION_METADATA_KEY = 'requiredPermissionCodes';

export const RequirePermission = (...permissionCodes: string[]) =>
  SetMetadata(REQUIRE_PERMISSION_METADATA_KEY, permissionCodes);
